"""Supabase + Google GenAI client initializers and SQLAlchemy local fallback store."""

import threading
import time
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, Generator, List, Optional

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    create_engine,
    insert,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, declarative_base, sessionmaker

from app.config import get_settings

settings = get_settings()
BASE_DIR = Path(__file__).resolve().parent.parent

_META_CACHE_LOCK = threading.Lock()
_META_CACHE_TTL_SECONDS = 300.0
_META_DEPT_CACHE: Dict[str, Any] = {"ts": 0.0, "key": "", "rows": None, "map": None}
_META_CAT_CACHE: Dict[str, Any] = {"ts": 0.0, "key": "", "rows": None, "map": None}


def invalidate_metadata_caches_sync() -> None:
    """Invalidate in-memory department_directory and grievance_category_master caches."""
    with _META_CACHE_LOCK:
        _META_DEPT_CACHE["ts"] = 0.0
        _META_DEPT_CACHE["rows"] = None
        _META_DEPT_CACHE["map"] = None
        _META_CAT_CACHE["ts"] = 0.0
        _META_CAT_CACHE["rows"] = None
        _META_CAT_CACHE["map"] = None

_db_url = (settings.database_url or "").strip()
if _db_url.startswith("sqlite"):
    engine = create_engine(
        _db_url,
        connect_args={"check_same_thread": False, "timeout": 30},
        pool_pre_ping=True,
    )
else:
    # SQLAlchemy 2.1 defaults bare postgresql:// to psycopg3, while requirements.txt installs psycopg2-binary.
    if _db_url.startswith("postgres://"):
        _db_url = "postgresql+psycopg2://" + _db_url[len("postgres://"):]
    elif _db_url.startswith("postgresql://"):
        _db_url = "postgresql+psycopg2://" + _db_url[len("postgresql://"):]

    # Postgres / Supabase Transaction Pooler (PgBouncer port 6543):
    # Disable prepared statements for psycopg3 when transaction pooling is used.
    pg_connect_args: Dict[str, Any] = {}
    pg_connect_args["connect_timeout"] = 3
    if "+psycopg" in _db_url and "+psycopg2" not in _db_url and ":6543" in _db_url:
        pg_connect_args["prepare_threshold"] = None
    engine = create_engine(
        _db_url,
        connect_args=pg_connect_args,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_timeout=15,
        pool_pre_ping=True,
        pool_recycle=settings.db_pool_recycle,
    )
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


_SUPABASE_DISABLED = False


def _activate_local_fallback() -> None:
    """Switch all repository operations to repo-local SQLite after a remote DB failure."""
    global engine, SessionLocal, _db_url, _SUPABASE_DISABLED
    _SUPABASE_DISABLED = True
    configured_local = (getattr(settings, "local_database_path", "") or "").strip()
    local_path = Path(configured_local).resolve() if configured_local else BASE_DIR / "nivaran_local.db"
    local_url = f"sqlite:///{local_path.as_posix()}"
    engine = create_engine(
        local_url,
        connect_args={"check_same_thread": False, "timeout": 30},
        pool_pre_ping=True,
    )
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    _db_url = local_url
    # DataStore consults these settings for every new request/client.
    settings.supabase_url = ""
    settings.supabase_service_key = ""
    _SUPABASE_TLS.client = None
    import os
    for env_key in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY", "SUPABASE_SERVICE_ROLE_KEY"):
        os.environ.pop(env_key, None)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


_SUPABASE_TLS = threading.local()


def get_supabase_client():
    """Return a thread-local Supabase client to avoid Windows [WinError 10035] socket contention."""
    # Benchmark/mock mode is deliberately hermetic: never let a stale .env
    # credential send tests or local demos to a remote Supabase endpoint.
    if _SUPABASE_DISABLED:
        return None
    live_settings = get_settings()
    if not live_settings.supabase_enabled or live_settings.is_benchmark_mock:
        return None
    client = getattr(_SUPABASE_TLS, "client", None)
    if client is None:
        from supabase import create_client

        client = create_client(
            live_settings.supabase_url.strip(),
            live_settings.supabase_service_key.strip(),
        )
        _SUPABASE_TLS.client = client
    return client


@lru_cache
def get_genai_client():
    """Return initialized Google GenAI client bypassing any injected localhost proxy (e.g. agy-byom :24180)."""
    import os

    # Clear injected localhost base URL overrides (e.g. agy-byom's http://127.0.0.1:24180)
    for env_key in ("GOOGLE_GEMINI_BASE_URL", "GOOGLE_VERTEX_BASE_URL"):
        val = (os.environ.get(env_key) or "").strip().lower()
        if "127.0.0.1" in val or "localhost" in val:
            os.environ.pop(env_key, None)

    api_key = (settings.gemini_api_key or "").strip()
    if not api_key or api_key.lower() == "agy-byom-local":
        return None

    from google import genai
    from google.genai import types

    if api_key.startswith("AQ."):
        return genai.Client(vertexai=True, api_key=api_key)

    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(base_url="https://generativelanguage.googleapis.com"),
    )


# ---------------------------------------------------------------------------
# Local SQLAlchemy Fallback ORM (mirrors backend/migrations/001_init_schema.sql)
# ---------------------------------------------------------------------------

class DepartmentDirectory(Base):
    __tablename__ = "department_directory"

    department_id = Column(String(64), primary_key=True, index=True)
    department_name = Column(Text, nullable=False)
    service_scope = Column(Text)
    jurisdiction_type = Column(Text)
    jurisdiction_mapping = Column(Text)
    contact_email_demo = Column(Text)
    contact_channel = Column(Text)
    mock_webhook_id = Column(Text)


class CategoryMaster(Base):
    __tablename__ = "grievance_category_master"

    category_id = Column(String(64), primary_key=True, index=True)
    category = Column(Text, nullable=False)
    subcategory = Column(Text)
    responsible_department_id = Column(
        String(64), ForeignKey("department_directory.department_id")
    )
    default_assignee = Column(Text)
    sla_days = Column(Integer, nullable=False)
    sensitive = Column(Boolean, nullable=False, default=False)
    identity_hiding = Column(Boolean, nullable=False, default=False)
    default_priority = Column(Text, default="Medium")
    auto_resolution_allowed = Column(Boolean, nullable=False, default=False)


class MockGrievanceHistory(Base):
    __tablename__ = "mock_grievance_history"

    grievance_id = Column(String(64), primary_key=True, index=True)
    complaint_text = Column(Text, nullable=False)
    category_id = Column(String(64), ForeignKey("grievance_category_master.category_id"))
    category = Column(Text)
    subcategory = Column(Text)
    department_id = Column(String(64), ForeignKey("department_directory.department_id"))
    broad_location_taluka = Column(Text)
    broad_location_locality = Column(Text)
    submission_date = Column(Text)
    resolution_date = Column(Text)
    status = Column(Text)
    resolution_text = Column(Text)
    citizen_feedback = Column(Text)
    priority = Column(Text)
    sla_days = Column(Integer)
    sensitive = Column(Boolean, default=False)
    identity_hiding = Column(Boolean, default=False)
    resolution_actor = Column(Text)
    ai_auto_closed = Column(Boolean, default=False)
    embedding = Column(JSON, nullable=True)


class IncidentCluster(Base):
    __tablename__ = "incident_clusters"

    incident_id = Column(String(64), primary_key=True, index=True)
    root_summary = Column(Text, nullable=False)
    category_id = Column(String(64), ForeignKey("grievance_category_master.category_id"))
    broad_location_taluka = Column(Text)
    status = Column(Text, default="SUGGESTED")
    ticket_count = Column(Integer, default=1)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class Grievance(Base):
    __tablename__ = "grievances"

    grievance_id = Column(String(64), primary_key=True, index=True)
    complaint_text = Column(Text, nullable=False)
    original_language = Column(Text, default="en")
    ai_summary = Column(Text)
    sentiment = Column(Text)
    category_id = Column(String(64), ForeignKey("grievance_category_master.category_id"))
    department_id = Column(String(64), ForeignKey("department_directory.department_id"))
    assigned_officer = Column(Text)
    broad_location_taluka = Column(Text)
    broad_location_locality = Column(Text)
    urgency = Column(Text, default="Medium")
    priority_score = Column(Float)
    status = Column(Text, default="OPEN")
    sensitive = Column(Boolean, default=False)
    identity_hiding = Column(Boolean, default=False)
    ai_confidence = Column(Float)
    policy_gate_reason = Column(Text)
    retrieved_case_ids = Column(JSON, default=list)
    incident_id = Column(String(64), ForeignKey("incident_clusters.incident_id"))
    sla_days = Column(Integer)
    due_date = Column(DateTime(timezone=True))
    sla_breach_risk = Column(Boolean, default=False)
    sla_alert_reason = Column(Text)
    langfuse_trace_url = Column(Text)
    resolution_text = Column(Text)
    embedding = Column(JSON, nullable=True)
    submission_date = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    # Phase 1 Governance & Two-Key Verification Metadata
    ai_predicted_category = Column(Text)
    ai_predicted_department = Column(Text)
    ai_predicted_priority = Column(Text)
    detected_language = Column(Text)
    human_overridden = Column(Boolean, default=False)
    override_fields = Column(JSON, default=list)
    override_source = Column(Text)
    corrective_action_note = Column(Text)
    work_order_ref = Column(Text)
    resolved_by = Column(Text)
    citizen_verified = Column(Boolean, default=False)
    citizen_feedback = Column(Text)
    verified_at = Column(DateTime(timezone=True), nullable=True)
    # Phase 2 Copilots, Proof Photo & Multi-Level Escalation
    proof_photo_url = Column(Text)
    closure_warning = Column(Text)
    ai_draft_used = Column(Boolean, default=False)
    escalation_level = Column(Integer, default=0)


class WorkOrder(Base):
    __tablename__ = "work_orders"

    work_order_id = Column(String(64), primary_key=True, index=True)
    grievance_id = Column(String(64), ForeignKey("grievances.grievance_id"))
    department_id = Column(String(64), ForeignKey("department_directory.department_id"))
    mock_webhook_id = Column(Text)
    action_type = Column(Text)
    payload = Column(JSON)
    status = Column(Text, default="DISPATCHED")
    created_at = Column(DateTime(timezone=True), default=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    log_id = Column(Integer, primary_key=True, autoincrement=True)
    grievance_id = Column(String(64), index=True)
    actor = Column(Text, nullable=False)
    model_or_agent = Column(Text)
    confidence = Column(Float)
    tool_or_action = Column(Text, nullable=False)
    policy_rule_applied = Column(Text)
    reasoning = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    prev_hash = Column(Text)
    payload_hash = Column(Text)
    entry_hash = Column(Text)


class AgentTrace(Base):
    """Local trace span cache so traces are inspectable in-app alongside Langfuse Cloud."""

    __tablename__ = "agent_traces"

    id = Column(Integer, primary_key=True, autoincrement=True)
    trace_id = Column(String(128), unique=True, nullable=False, index=True)
    grievance_id = Column(String(64), nullable=False, index=True)
    langfuse_trace_url = Column(Text)
    spans = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class IdempotencyRecord(Base):
    """Idempotency ledger preventing duplicate ticket creation on accidental retries."""

    __tablename__ = "idempotency_keys"

    idempotency_key = Column(String(128), primary_key=True, index=True)
    grievance_id = Column(String(64), nullable=False, index=True)
    payload_hash = Column(String(128), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class DeadLetterJob(Base):
    """Dead-letter records for background jobs that exhausted max retry attempts."""

    __tablename__ = "dead_letter_jobs"

    dlq_id = Column(String(64), primary_key=True, index=True)
    grievance_id = Column(String(64), nullable=False, index=True)
    payload = Column(JSON, nullable=False)
    error_message = Column(Text, nullable=False)
    attempts = Column(Integer, nullable=False, default=3)
    status = Column(String(32), nullable=False, default="DEAD_LETTER")
    created_at = Column(DateTime(timezone=True), default=utcnow)
    replayed_at = Column(DateTime(timezone=True), nullable=True)


def _row_to_dict(obj: Any) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for col in obj.__table__.columns:
        val = getattr(obj, col.name)
        if isinstance(val, datetime):
            out[col.name] = val.isoformat()
        else:
            out[col.name] = val
    return out


class DataStore:
    """Unified Supabase + SQLAlchemy fallback data repository."""

    def __init__(self, db: Optional[Session] = None):
        self.db = db
        self.sb = get_supabase_client()

    @property
    def using_supabase(self) -> bool:
        return self.sb is not None

    def _meta_cache_key(self) -> str:
        if self.sb:
            return f"supabase:{(get_settings().supabase_url or '').strip()}"
        return ""

    def _load_categories_cached(self) -> tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]]]:
        if not self.sb:
            rows = [_row_to_dict(r) for r in self.db.query(CategoryMaster).order_by(CategoryMaster.category_id).all()]
            return rows, {str(r.get("category_id")): r for r in rows if r.get("category_id")}
        key = self._meta_cache_key()
        now = time.monotonic()
        with _META_CACHE_LOCK:
            if (
                _META_CAT_CACHE["key"] == key
                and _META_CAT_CACHE["rows"] is not None
                and _META_CAT_CACHE["map"] is not None
                and (now - _META_CAT_CACHE["ts"]) < _META_CACHE_TTL_SECONDS
            ):
                return list(_META_CAT_CACHE["rows"]), _META_CAT_CACHE["map"]
        rows = self.sb.table("grievance_category_master").select("*").order("category_id").execute().data or []
        mapping = {str(r.get("category_id")): r for r in rows if r.get("category_id")}
        with _META_CACHE_LOCK:
            _META_CAT_CACHE["key"] = key
            _META_CAT_CACHE["ts"] = now
            _META_CAT_CACHE["rows"] = rows
            _META_CAT_CACHE["map"] = mapping
        return list(rows), mapping

    def _load_departments_cached(self) -> tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]]]:
        if not self.sb:
            rows = [_row_to_dict(r) for r in self.db.query(DepartmentDirectory).order_by(DepartmentDirectory.department_id).all()]
            return rows, {str(r.get("department_id")): r for r in rows if r.get("department_id")}
        key = self._meta_cache_key()
        now = time.monotonic()
        with _META_CACHE_LOCK:
            if (
                _META_DEPT_CACHE["key"] == key
                and _META_DEPT_CACHE["rows"] is not None
                and _META_DEPT_CACHE["map"] is not None
                and (now - _META_DEPT_CACHE["ts"]) < _META_CACHE_TTL_SECONDS
            ):
                return list(_META_DEPT_CACHE["rows"]), _META_DEPT_CACHE["map"]
        rows = self.sb.table("department_directory").select("*").order("department_id").execute().data or []
        mapping = {str(r.get("department_id")): r for r in rows if r.get("department_id")}
        with _META_CACHE_LOCK:
            _META_DEPT_CACHE["key"] = key
            _META_DEPT_CACHE["ts"] = now
            _META_DEPT_CACHE["rows"] = rows
            _META_DEPT_CACHE["map"] = mapping
        return list(rows), mapping

    def list_categories(self) -> List[Dict[str, Any]]:
        rows, _ = self._load_categories_cached()
        return rows

    def get_category(self, category_id: str) -> Optional[Dict[str, Any]]:
        if not category_id:
            return None
        _, mapping = self._load_categories_cached()
        return mapping.get(str(category_id))

    def list_departments(self) -> List[Dict[str, Any]]:
        rows, _ = self._load_departments_cached()
        return rows

    def get_department(self, department_id: str) -> Optional[Dict[str, Any]]:
        if not department_id:
            return None
        _, mapping = self._load_departments_cached()
        return mapping.get(str(department_id))

    def list_history(
        self,
        category_id: Optional[str] = None,
        taluka: Optional[str] = None,
        q: Optional[str] = None,
        limit: int = 200,
    ) -> List[Dict[str, Any]]:
        if self.sb:
            query = self.sb.table("mock_grievance_history").select(
                "grievance_id,complaint_text,category_id,category,subcategory,department_id,"
                "broad_location_taluka,broad_location_locality,submission_date,resolution_date,"
                "status,resolution_text,citizen_feedback,priority,sla_days,sensitive,identity_hiding,"
                "resolution_actor,ai_auto_closed"
            )
            if category_id:
                query = query.eq("category_id", category_id)
            if taluka:
                query = query.ilike("broad_location_taluka", f"%{taluka}%")
            if q:
                query = query.ilike("complaint_text", f"%{q}%")
            return query.limit(limit).execute().data or []

        query = self.db.query(MockGrievanceHistory)
        if category_id:
            query = query.filter(MockGrievanceHistory.category_id == category_id)
        if taluka:
            query = query.filter(MockGrievanceHistory.broad_location_taluka.ilike(f"%{taluka}%"))
        if q:
            query = query.filter(MockGrievanceHistory.complaint_text.ilike(f"%{q}%"))
        return [_row_to_dict(r) for r in query.limit(limit).all()]

    def match_historical_rpc(self, query_embedding: List[float], match_count: int = 5) -> List[Dict[str, Any]]:
        if self.sb:
            resp = self.sb.rpc(
                "match_historical_grievances",
                {"query_embedding": query_embedding, "match_count": match_count},
            ).execute()
            return resp.data or []
        return []

    def list_grievances(
        self,
        category_id: Optional[str] = None,
        taluka: Optional[str] = None,
        status: Optional[str] = None,
        sensitive: Optional[bool] = None,
        sla_breach_risk: Optional[bool] = None,
    ) -> List[Dict[str, Any]]:
        if self.sb:
            query = self.sb.table("grievances").select("*").order("submission_date", desc=True)
            if category_id:
                query = query.eq("category_id", category_id)
            if taluka:
                query = query.eq("broad_location_taluka", taluka)
            if status:
                query = query.eq("status", status)
            if sensitive is not None:
                query = query.eq("sensitive", sensitive)
            if sla_breach_risk is not None:
                query = query.eq("sla_breach_risk", sla_breach_risk)
            return query.execute().data or []

        query = self.db.query(Grievance).order_by(Grievance.submission_date.desc())
        if category_id:
            query = query.filter(Grievance.category_id == category_id)
        if taluka:
            query = query.filter(Grievance.broad_location_taluka == taluka)
        if status:
            query = query.filter(Grievance.status == status)
        if sensitive is not None:
            query = query.filter(Grievance.sensitive == sensitive)
        if sla_breach_risk is not None:
            query = query.filter(Grievance.sla_breach_risk == sla_breach_risk)
        return [_row_to_dict(r) for r in query.all()]

    def get_grievance(self, grievance_id: str) -> Optional[Dict[str, Any]]:
        if self.sb:
            rows = self.sb.table("grievances").select("*").eq("grievance_id", grievance_id).limit(1).execute().data
            return rows[0] if rows else None
        row = self.db.query(Grievance).filter(Grievance.grievance_id == grievance_id).first()
        return _row_to_dict(row) if row else None

    def insert_grievance(self, record: Dict[str, Any]) -> Dict[str, Any]:
        if self.sb:
            return self._sb_safe_write("grievances", "insert", record)
        obj = Grievance(**record)
        self.db.add(obj)
        self.db.commit()
        self.db.refresh(obj)
        return _row_to_dict(obj)

    def upsert_grievance(self, record: Dict[str, Any]) -> Dict[str, Any]:
        """Update pre-queued grievance if it exists, otherwise insert a new record."""
        gid = record["grievance_id"]
        if self.sb:
            payload = dict(record)
            payload["updated_at"] = utcnow().isoformat()
            return self._sb_safe_write("grievances", "upsert", payload, on_conflict="grievance_id")
        existing = self.db.query(Grievance).filter(Grievance.grievance_id == gid).first()
        if existing:
            for k, v in record.items():
                if k != "grievance_id":
                    setattr(existing, k, v)
            existing.updated_at = utcnow()
            self.db.commit()
            self.db.refresh(existing)
            return _row_to_dict(existing)
        return self.insert_grievance(record)

    def update_grievance(self, grievance_id: str, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        if self.sb:
            payload = dict(updates)
            payload["updated_at"] = utcnow().isoformat()
            res = self._sb_safe_write(
                "grievances", "update", payload, match_col="grievance_id", match_val=grievance_id
            )
            return res if res else self.get_grievance(grievance_id)
        row = self.db.query(Grievance).filter(Grievance.grievance_id == grievance_id).first()
        if not row:
            return None
        for k, v in updates.items():
            setattr(row, k, v)
        row.updated_at = utcnow()
        self.db.commit()
        self.db.refresh(row)
        return _row_to_dict(row)

    def list_incidents(self) -> List[Dict[str, Any]]:
        if self.sb:
            return self.sb.table("incident_clusters").select("*").order("created_at", desc=True).execute().data or []
        return [_row_to_dict(r) for r in self.db.query(IncidentCluster).order_by(IncidentCluster.created_at.desc()).all()]

    def get_incident(self, incident_id: str) -> Optional[Dict[str, Any]]:
        if self.sb:
            rows = self.sb.table("incident_clusters").select("*").eq("incident_id", incident_id).limit(1).execute().data
            return rows[0] if rows else None
        row = self.db.query(IncidentCluster).filter(IncidentCluster.incident_id == incident_id).first()
        return _row_to_dict(row) if row else None

    def insert_incident(self, record: Dict[str, Any]) -> Dict[str, Any]:
        if self.sb:
            res = self.sb.table("incident_clusters").insert(record).execute()
            return res.data[0] if res.data else record
        obj = IncidentCluster(**record)
        self.db.add(obj)
        self.db.commit()
        self.db.refresh(obj)
        return _row_to_dict(obj)

    def update_incident(self, incident_id: str, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        if self.sb:
            res = self.sb.table("incident_clusters").update(updates).eq("incident_id", incident_id).execute()
            return res.data[0] if res.data else self.get_incident(incident_id)
        row = self.db.query(IncidentCluster).filter(IncidentCluster.incident_id == incident_id).first()
        if not row:
            return None
        for k, v in updates.items():
            setattr(row, k, v)
        self.db.commit()
        self.db.refresh(row)
        return _row_to_dict(row)

    def list_work_orders(self, grievance_id: Optional[str] = None) -> List[Dict[str, Any]]:
        if self.sb:
            q = self.sb.table("work_orders").select("*").order("created_at", desc=True)
            if grievance_id:
                q = q.eq("grievance_id", grievance_id)
            return q.execute().data or []
        q = self.db.query(WorkOrder).order_by(WorkOrder.created_at.desc())
        if grievance_id:
            q = q.filter(WorkOrder.grievance_id == grievance_id)
        return [_row_to_dict(r) for r in q.all()]

    def insert_work_order(self, record: Dict[str, Any]) -> Dict[str, Any]:
        if self.sb:
            res = self.sb.table("work_orders").insert(record).execute()
            return res.data[0] if res.data else record
        obj = WorkOrder(**record)
        self.db.add(obj)
        self.db.commit()
        self.db.refresh(obj)
        return _row_to_dict(obj)

    def list_audit_logs(
        self, grievance_id: Optional[str] = None, actor: Optional[str] = None, limit: int = 150
    ) -> List[Dict[str, Any]]:
        if self.sb:
            q = self.sb.table("audit_logs").select("*").order("created_at", desc=True)
            if grievance_id:
                q = q.eq("grievance_id", grievance_id)
            if actor:
                q = q.eq("actor", actor)
            return q.limit(limit).execute().data or []
        q = self.db.query(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.log_id.desc())
        if grievance_id:
            q = q.filter(AuditLog.grievance_id == grievance_id)
        if actor:
            q = q.filter(AuditLog.actor == actor)
        return [_row_to_dict(r) for r in q.limit(limit).all()]

    _PHASE1_OPTIONAL_GRIEVANCE_COLS = {
        "ai_predicted_category",
        "ai_predicted_department",
        "ai_predicted_priority",
        "detected_language",
        "human_overridden",
        "override_fields",
        "override_source",
        "corrective_action_note",
        "work_order_ref",
        "resolved_by",
        "citizen_verified",
        "citizen_feedback",
        "verified_at",
        "proof_photo_url",
        "closure_warning",
        "ai_draft_used",
        "escalation_level",
    }
    _PHASE1_OPTIONAL_AUDIT_COLS = {"prev_hash", "payload_hash", "entry_hash"}

    def _sb_safe_write(
        self,
        table_name: str,
        op: str,
        payload: Dict[str, Any],
        *,
        on_conflict: Optional[str] = None,
        match_col: Optional[str] = None,
        match_val: Optional[Any] = None,
    ) -> Dict[str, Any]:
        """Execute Supabase write and strip optional Phase 1 columns if migration 002 is not yet applied."""
        clean_payload = dict(payload)
        optional_cols = (
            self._PHASE1_OPTIONAL_AUDIT_COLS
            if table_name == "audit_logs"
            else self._PHASE1_OPTIONAL_GRIEVANCE_COLS
        )
        for attempt in range(2):
            try:
                tbl = self.sb.table(table_name)
                if op == "insert":
                    res = tbl.insert(clean_payload).execute()
                elif op == "upsert":
                    res = tbl.upsert(clean_payload, on_conflict=on_conflict).execute()
                else:
                    res = tbl.update(clean_payload).eq(match_col, match_val).execute()
                return res.data[0] if res.data else clean_payload
            except Exception as exc:
                msg = str(exc)
                if attempt == 0 and (
                    "PGRST204" in msg
                    or "42703" in msg
                    or "does not exist" in msg
                    or "Could not find the" in msg
                ):
                    clean_payload = {
                        k: v for k, v in clean_payload.items() if k not in optional_cols
                    }
                    if not clean_payload:
                        return payload
                    continue
                raise
        return clean_payload

    def list_audit_logs_chronological(self, limit: int = 5000) -> List[Dict[str, Any]]:
        """Fetch audit entries in strictly ascending log_id order for sequential hash verification."""
        if self.sb:
            return (
                self.sb.table("audit_logs")
                .select("*")
                .order("log_id", desc=False)
                .limit(limit)
                .execute()
                .data
                or []
            )
        q = self.db.query(AuditLog).order_by(AuditLog.log_id.asc())
        return [_row_to_dict(r) for r in q.limit(limit).all()]

    def get_latest_chained_audit_log(self) -> Optional[Dict[str, Any]]:
        """Fetch the most recent audit entry that already carries an entry_hash."""
        if self.sb:
            try:
                rows = (
                    self.sb.table("audit_logs")
                    .select("log_id,entry_hash")
                    .not_.is_("entry_hash", "null")
                    .order("log_id", desc=True)
                    .limit(1)
                    .execute()
                    .data
                )
                return rows[0] if rows else None
            except Exception:
                return None
        row = (
            self.db.query(AuditLog)
            .filter(AuditLog.entry_hash.isnot(None))
            .order_by(AuditLog.log_id.desc())
            .first()
        )
        return _row_to_dict(row) if row else None

    def insert_audit_log(self, record: Dict[str, Any]) -> Dict[str, Any]:
        if self.sb:
            return self._sb_safe_write("audit_logs", "insert", record)
        obj = AuditLog(**record)
        self.db.add(obj)
        self.db.commit()
        self.db.refresh(obj)
        return _row_to_dict(obj)

    def save_local_trace(
        self, trace_id: str, grievance_id: str, langfuse_trace_url: str, spans: List[Dict[str, Any]]
    ) -> None:
        if self.sb:
            try:
                self.sb.table("agent_traces").upsert(
                    {
                        "trace_id": trace_id,
                        "grievance_id": grievance_id,
                        "langfuse_trace_url": langfuse_trace_url,
                        "spans": spans,
                    },
                    on_conflict="trace_id",
                ).execute()
                return
            except Exception:
                pass
        if self.db is None:
            return
        obj = AgentTrace(
            trace_id=trace_id,
            grievance_id=grievance_id,
            langfuse_trace_url=langfuse_trace_url,
            spans=spans,
        )
        self.db.add(obj)
        self.db.commit()

    def get_local_trace(self, grievance_id: str) -> Optional[Dict[str, Any]]:
        if self.sb:
            try:
                rows = (
                    self.sb.table("agent_traces")
                    .select("*")
                    .eq("grievance_id", grievance_id)
                    .order("id", desc=True)
                    .limit(1)
                    .execute()
                    .data
                )
                if rows:
                    return rows[0]
            except Exception:
                pass
        if self.db is None:
            return None
        row = (
            self.db.query(AgentTrace)
            .filter(AgentTrace.grievance_id == grievance_id)
            .order_by(AgentTrace.id.desc())
            .first()
        )
        return _row_to_dict(row) if row else None

    def get_idempotency_record(self, idempotency_key: str) -> Optional[Dict[str, Any]]:
        if self.sb:
            try:
                rows = (
                    self.sb.table("idempotency_keys")
                    .select("*")
                    .eq("idempotency_key", idempotency_key)
                    .limit(1)
                    .execute()
                    .data
                )
                if rows:
                    return rows[0]
            except Exception:
                pass
        if self.db is None:
            return None
        row = (
            self.db.query(IdempotencyRecord)
            .filter(IdempotencyRecord.idempotency_key == idempotency_key)
            .first()
        )
        return _row_to_dict(row) if row else None

    def save_idempotency_record(
        self, idempotency_key: str, grievance_id: str, payload_hash: str
    ) -> Dict[str, Any]:
        rec = {
            "idempotency_key": idempotency_key,
            "grievance_id": grievance_id,
            "payload_hash": payload_hash,
        }
        if self.sb:
            try:
                res = self.sb.table("idempotency_keys").insert(rec).execute()
                return res.data[0] if res.data else rec
            except Exception:
                existing = self.get_idempotency_record(idempotency_key)
                if existing:
                    return existing
        if self.db is None:
            return rec
        # INSERT ... ON CONFLICT is the correctness boundary for duplicate bursts.
        # A read-then-insert sequence races under 15-200 simultaneous retries.
        try:
            stmt = insert(IdempotencyRecord).values(**rec)
            if _db_url.startswith("sqlite"):
                from sqlalchemy.dialects.sqlite import insert as sqlite_insert
                stmt = sqlite_insert(IdempotencyRecord).values(**rec).on_conflict_do_nothing(
                    index_elements=["idempotency_key"]
                )
            elif _db_url.startswith("postgres"):
                from sqlalchemy.dialects.postgresql import insert as pg_insert
                stmt = pg_insert(IdempotencyRecord).values(**rec).on_conflict_do_nothing(
                    index_elements=["idempotency_key"]
                )
            self.db.execute(stmt)
            self.db.commit()
        except IntegrityError:
            self.db.rollback()
        existing_row = self.db.query(IdempotencyRecord).filter(
            IdempotencyRecord.idempotency_key == idempotency_key
        ).first()
        return _row_to_dict(existing_row) if existing_row else rec

    def insert_dead_letter_job(self, record: Dict[str, Any]) -> Dict[str, Any]:
        if self.sb:
            try:
                res = self.sb.table("dead_letter_jobs").insert(record).execute()
                return res.data[0] if res.data else record
            except Exception:
                pass
        if self.db is None:
            return record
        obj = DeadLetterJob(**record)
        self.db.add(obj)
        self.db.commit()
        self.db.refresh(obj)
        return _row_to_dict(obj)

    def list_dead_letter_jobs(self, status: Optional[str] = None, limit: int = 100) -> List[Dict[str, Any]]:
        if self.sb:
            try:
                q = self.sb.table("dead_letter_jobs").select("*").order("created_at", desc=True)
                if status:
                    q = q.eq("status", status)
                return q.limit(limit).execute().data or []
            except Exception:
                pass
        if self.db is None:
            return []
        q = self.db.query(DeadLetterJob).order_by(DeadLetterJob.created_at.desc())
        if status:
            q = q.filter(DeadLetterJob.status == status)
        return [_row_to_dict(r) for r in q.limit(limit).all()]

    def get_dead_letter_job(self, dlq_id: str) -> Optional[Dict[str, Any]]:
        if self.sb:
            try:
                rows = (
                    self.sb.table("dead_letter_jobs")
                    .select("*")
                    .eq("dlq_id", dlq_id)
                    .limit(1)
                    .execute()
                    .data
                )
                if rows:
                    return rows[0]
            except Exception:
                pass
        if self.db is None:
            return None
        row = self.db.query(DeadLetterJob).filter(DeadLetterJob.dlq_id == dlq_id).first()
        return _row_to_dict(row) if row else None

    def update_dead_letter_job(self, dlq_id: str, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        if self.sb:
            try:
                res = self.sb.table("dead_letter_jobs").update(updates).eq("dlq_id", dlq_id).execute()
                if res.data:
                    return res.data[0]
            except Exception:
                pass
        if self.db is None:
            return None
        row = self.db.query(DeadLetterJob).filter(DeadLetterJob.dlq_id == dlq_id).first()
        if not row:
            return None
        for k, v in updates.items():
            setattr(row, k, v)
        self.db.commit()
        self.db.refresh(row)
        return _row_to_dict(row)


def init_db() -> None:
    """Create local fallback tables and safely add Phase 1 nullable columns on SQLite or Postgres."""
    from sqlalchemy import text as sql_text

    # Test fixtures and remote->local fallback can swap the bound engine. Never
    # let metadata cached for the previous store hide a newly seeded catalog.
    invalidate_metadata_caches_sync()

    try:
        Base.metadata.create_all(bind=engine)
    except Exception as exc:
        if not _db_url.startswith("sqlite"):
            import logging
            logging.getLogger("nivaran.database").warning(
                "Configured database unreachable; switching to repo-local SQLite fallback: %s", exc
            )
            _activate_local_fallback()
            Base.metadata.create_all(bind=engine)
        else:
            raise

    # A configured Supabase client is not proof that the network is usable.
    # Probe once at startup so a dead/stale credential cannot turn every read
    # into a 500; all subsequent requests use the same local fallback store.
    if get_supabase_client() is not None:
        try:
            get_supabase_client().table("department_directory").select("department_id").limit(1).execute()
        except Exception as exc:
            import logging
            logging.getLogger("nivaran.database").warning(
                "Supabase probe failed; switching to repo-local SQLite fallback: %s", exc
            )
            _activate_local_fallback()
            Base.metadata.create_all(bind=engine)
    if _db_url.startswith("sqlite"):
        grievance_migrations = [
            ("ai_predicted_category", "TEXT"),
            ("ai_predicted_department", "TEXT"),
            ("ai_predicted_priority", "TEXT"),
            ("detected_language", "TEXT"),
            ("human_overridden", "BOOLEAN DEFAULT 0"),
            ("override_fields", "TEXT"),
            ("override_source", "TEXT"),
            ("corrective_action_note", "TEXT"),
            ("work_order_ref", "TEXT"),
            ("resolved_by", "TEXT"),
            ("citizen_verified", "BOOLEAN DEFAULT 0"),
            ("citizen_feedback", "TEXT"),
            ("verified_at", "DATETIME"),
            ("proof_photo_url", "TEXT"),
            ("closure_warning", "TEXT"),
            ("ai_draft_used", "BOOLEAN DEFAULT 0"),
            ("escalation_level", "INTEGER DEFAULT 0"),
        ]
        audit_migrations = [
            ("prev_hash", "TEXT"),
            ("payload_hash", "TEXT"),
            ("entry_hash", "TEXT"),
        ]
        with engine.begin() as conn:
            existing_g = {
                row[1] for row in conn.execute(sql_text("PRAGMA table_info(grievances)")).fetchall()
            }
            for col_name, col_type in grievance_migrations:
                if col_name not in existing_g:
                    conn.execute(
                        sql_text(f"ALTER TABLE grievances ADD COLUMN {col_name} {col_type}")
                    )

            existing_a = {
                row[1] for row in conn.execute(sql_text("PRAGMA table_info(audit_logs)")).fetchall()
            }
            for col_name, col_type in audit_migrations:
                if col_name not in existing_a:
                    conn.execute(
                        sql_text(f"ALTER TABLE audit_logs ADD COLUMN {col_name} {col_type}")
                    )
    else:
        pg_ddl = [
            """
            ALTER TABLE IF EXISTS audit_logs
                ADD COLUMN IF NOT EXISTS prev_hash TEXT,
                ADD COLUMN IF NOT EXISTS payload_hash TEXT,
                ADD COLUMN IF NOT EXISTS entry_hash TEXT
            """,
            """
            ALTER TABLE IF EXISTS grievances
                ADD COLUMN IF NOT EXISTS ai_predicted_category TEXT,
                ADD COLUMN IF NOT EXISTS ai_predicted_department TEXT,
                ADD COLUMN IF NOT EXISTS ai_predicted_priority TEXT,
                ADD COLUMN IF NOT EXISTS detected_language TEXT,
                ADD COLUMN IF NOT EXISTS human_overridden BOOLEAN DEFAULT FALSE,
                ADD COLUMN IF NOT EXISTS override_fields JSONB DEFAULT '[]'::jsonb,
                ADD COLUMN IF NOT EXISTS override_source TEXT,
                ADD COLUMN IF NOT EXISTS corrective_action_note TEXT,
                ADD COLUMN IF NOT EXISTS work_order_ref TEXT,
                ADD COLUMN IF NOT EXISTS resolved_by TEXT,
                ADD COLUMN IF NOT EXISTS citizen_verified BOOLEAN DEFAULT FALSE,
                ADD COLUMN IF NOT EXISTS citizen_feedback TEXT,
                ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
                ADD COLUMN IF NOT EXISTS proof_photo_url TEXT,
                ADD COLUMN IF NOT EXISTS closure_warning TEXT,
                ADD COLUMN IF NOT EXISTS ai_draft_used BOOLEAN DEFAULT FALSE,
                ADD COLUMN IF NOT EXISTS escalation_level INTEGER DEFAULT 0
            """,
        ]
        try:
            with engine.begin() as conn:
                for stmt in pg_ddl:
                    conn.execute(sql_text(stmt))
        except Exception:
            # Safe fallback if DB user lacks ALTER permissions; _sb_safe_write also strips missing cols
            pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_store(db: Session) -> DataStore:
    return DataStore(db=db)
