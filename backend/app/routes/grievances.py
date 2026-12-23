"""Grievance routes: non-blocking HTTP 202 async intake, status polling, tracking, dispute & RBAC routing."""

import asyncio
import hashlib
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.agents.action_agent import dispatch_work_order, record_audit_entry
from app.agents.intake import extract_grievance_draft
from app.agents.rag_cluster import retrieve_similar_history
from app.cache import (
    CACHE_KEY_CATEGORIES,
    cache_get_json,
    cache_set_json,
    invalidate_grievance_caches,
    reserve_idempotency_key_redis,
)
from app.database import DataStore, get_db, get_store
from app.security import (
    AuthenticatedUser,
    get_optional_user,
    limiter,
    require_roles,
    sanitize_untrusted_text,
    settings,
    validate_grievance_id,
)
from app.utils import embed_text, mask_pii
from app.worker import TERMINAL_STATUSES, map_lifecycle_state, worker_runtime

router = APIRouter(prefix="/api", tags=["Grievances"])

MAX_AUDIO_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB


class GrievanceCreateRequest(BaseModel):
    complaint_text: str = Field(..., min_length=3, max_length=4000)
    original_language: str = Field(default="auto", max_length=16)
    confirmed_category_id: Optional[str] = Field(default=None, max_length=32)
    confirmed_taluka: Optional[str] = Field(default=None, max_length=64)
    confirmed_locality: Optional[str] = Field(default=None, max_length=120)
    confirmed_urgency: Optional[str] = Field(default=None, max_length=24)
    confirmed_summary: Optional[str] = Field(default=None, max_length=1000)
    simulated_hours_ago: Optional[int] = Field(default=0, ge=0, le=720)
    idempotency_key: Optional[str] = Field(default=None, max_length=128)


class AssignRequest(BaseModel):
    department_id: str = Field(..., min_length=2, max_length=64)
    assigned_officer: str = Field(..., min_length=2, max_length=120)
    officer_name: Optional[str] = Field(default=None, max_length=120)
    note: Optional[str] = Field(default=None, max_length=500)


class StatusUpdateRequest(BaseModel):
    status: str = Field(..., min_length=2, max_length=32)
    resolution_text: Optional[str] = Field(default=None, max_length=2000)
    officer_name: Optional[str] = Field(default=None, max_length=120)
    ai_auto_closed: bool = False


class DisputeRequest(BaseModel):
    reason: str = Field(..., min_length=5, max_length=1500)
    citizen_label: str = Field(default="Citizen", max_length=80)


def _serialize_grievance(
    row: Dict[str, Any],
    store: DataStore,
    public_view: bool = False,
) -> Dict[str, Any]:
    """Return grievance dict without embedding vector, enforcing identity_hiding/public masking."""
    data = {k: v for k, v in row.items() if k != "embedding"}
    is_sensitive = bool(data.get("sensitive"))
    hide = bool(data.get("identity_hiding")) or (public_view and is_sensitive)
    if hide:
        data["complaint_text"] = mask_pii(data.get("complaint_text") or "")
        data["broad_location_locality"] = "Protected Locality (Identity Hidden)"
    elif public_view:
        data["complaint_text"] = mask_pii(data.get("complaint_text") or "")

    data["ai_summary"] = mask_pii(data.get("ai_summary") or "")
    if data.get("resolution_text"):
        data["resolution_text"] = mask_pii(data.get("resolution_text") or "")

    dept = store.get_department(data.get("department_id", ""))
    cat = store.get_category(data.get("category_id", ""))
    data["department_name"] = dept["department_name"] if dept else data.get("department_id")
    data["category"] = cat["category"] if cat else data.get("category_id")
    data["subcategory"] = cat.get("subcategory", "") if cat else ""
    data["sla_disclaimer"] = "Demo SLA value from HackFusion 4.0 dataset"
    return data


@router.post("/grievances/draft")
@limiter.limit(settings.rate_limit_submit)
async def create_grievance_draft(request: Request, db: Session = Depends(get_db)):
    """
    Public Citizen Confirmation Gate (Stage 1):
    Accepts JSON ({complaint_text, original_language}) OR multipart/form-data (text or audio file).
    """
    content_type = request.headers.get("content-type", "")
    complaint_text = ""
    original_language = "auto"
    audio_bytes: Optional[bytes] = None
    audio_mime: Optional[str] = None

    if "multipart/form-data" in content_type or "application/x-www-form-urlencoded" in content_type:
        form = await request.form()
        complaint_text = sanitize_untrusted_text(str(form.get("complaint_text") or ""), max_length=4000)
        original_language = sanitize_untrusted_text(str(form.get("original_language") or "auto"), max_length=16) or "auto"
        audio_file = form.get("audio")
        if audio_file is not None and hasattr(audio_file, "read"):
            audio_bytes = await audio_file.read(MAX_AUDIO_UPLOAD_BYTES + 1)
            if len(audio_bytes) > MAX_AUDIO_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail="Audio upload exceeds 10 MB limit.",
                )
            audio_mime = getattr(audio_file, "content_type", None) or "audio/webm"
    else:
        body = await request.json()
        complaint_text = sanitize_untrusted_text(str(body.get("complaint_text") or ""), max_length=4000)
        original_language = sanitize_untrusted_text(str(body.get("original_language") or "auto"), max_length=16) or "auto"

    if not complaint_text and not audio_bytes:
        raise HTTPException(
            status_code=400, detail="Provide 'complaint_text' or an uploaded 'audio' file."
        )

    store = get_store(db)
    try:
        draft = extract_grievance_draft(
            complaint_text=complaint_text,
            store=store,
            language_hint=original_language,
            audio_bytes=audio_bytes,
            audio_mime_type=audio_mime,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    cat = store.get_category(draft["suggested_category_id"])
    return {
        "draft": draft,
        "policy_preview": {
            "category_id": cat["category_id"] if cat else draft["suggested_category_id"],
            "sla_days": int(cat["sla_days"]) if cat else 7,
            "sensitive": bool(cat["sensitive"]) if cat else False,
            "identity_hiding": bool(cat["identity_hiding"]) if cat else False,
            "auto_resolution_allowed": bool(cat["auto_resolution_allowed"]) if cat else False,
        },
    }


@router.post("/grievances", status_code=status.HTTP_202_ACCEPTED)
@router.post("/grievances/async", status_code=status.HTTP_202_ACCEPTED)
@limiter.limit(settings.rate_limit_submit)
async def submit_grievance(
    request: Request,
    req: GrievanceCreateRequest,
    db: Session = Depends(get_db),
):
    """
    Public Stage 2 (Non-Blocking Async Ingestion):
    Validates payload + optional Idempotency-Key, persists ticket immediately with status QUEUED,
    enqueues background job onto Redis/asyncio worker, and returns HTTP 202 Accepted immediately.
    """
    clean_text = sanitize_untrusted_text(req.complaint_text, max_length=4000)
    if len(clean_text) < 3:
        raise HTTPException(status_code=400, detail="Complaint text is too short after sanitization.")

    store = get_store(db)
    cat_row: Optional[Dict[str, Any]] = None
    if req.confirmed_category_id:
        cached_cats = await cache_get_json(CACHE_KEY_CATEGORIES)
        if cached_cats and isinstance(cached_cats.get("categories"), list):
            cat_row = next(
                (c for c in cached_cats["categories"] if c.get("category_id") == req.confirmed_category_id),
                None,
            )
        if cat_row is None:
            raw_map = await cache_get_json("nivaran:meta:categories_map")
            if isinstance(raw_map, dict):
                cat_row = raw_map.get(req.confirmed_category_id)
        if cat_row is None:
            all_cats = store.list_categories()
            cat_dict = {c["category_id"]: c for c in all_cats}
            await cache_set_json(
                "nivaran:meta:categories_map",
                cat_dict,
                ttl_seconds=settings.redis_cache_ttl_metadata,
            )
            cat_row = cat_dict.get(req.confirmed_category_id)
        if not cat_row:
            raise HTTPException(
                status_code=400,
                detail=f"Unknown category_id '{req.confirmed_category_id}'.",
            )

    raw_idem = request.headers.get("Idempotency-Key") or req.idempotency_key or ""
    idem_key = sanitize_untrusted_text(raw_idem, max_length=128)
    payload_hash = hashlib.sha256(
        json.dumps(
            {
                "complaint_text": clean_text,
                "original_language": req.original_language,
                "confirmed_category_id": req.confirmed_category_id,
                "confirmed_taluka": req.confirmed_taluka,
                "confirmed_locality": req.confirmed_locality,
            },
            sort_keys=True,
        ).encode("utf-8")
    ).hexdigest()

    if idem_key:
        existing_idem = store.get_idempotency_record(idem_key)
        if existing_idem:
            existing_gid = existing_idem["grievance_id"]
            existing_grv = store.get_grievance(existing_gid)
            existing_status = (existing_grv or {}).get("status", "QUEUED")
            return JSONResponse(
                status_code=status.HTTP_202_ACCEPTED,
                content={
                    "ticket_id": existing_gid,
                    "grievance_id": existing_gid,
                    "status": existing_status,
                    "lifecycle_state": map_lifecycle_state(existing_status),
                    "poll_url": f"/api/grievances/{existing_gid}/status",
                    "idempotent_replay": True,
                },
            )

    grievance_id = f"GRV-2026-{uuid.uuid4().hex[:6].upper()}"
    if idem_key:
        is_new, reserved_gid = await reserve_idempotency_key_redis(idem_key, grievance_id)
        if not is_new:
            existing_grv = store.get_grievance(reserved_gid)
            existing_status = (existing_grv or {}).get("status", "QUEUED")
            return JSONResponse(
                status_code=status.HTTP_202_ACCEPTED,
                content={
                    "ticket_id": reserved_gid,
                    "grievance_id": reserved_gid,
                    "status": existing_status,
                    "lifecycle_state": map_lifecycle_state(existing_status),
                    "poll_url": f"/api/grievances/{reserved_gid}/status",
                    "idempotent_replay": True,
                },
            )

    sub_dt = datetime.now(timezone.utc) - timedelta(hours=req.simulated_hours_ago or 0)
    sub_val = sub_dt.isoformat() if store.using_supabase else sub_dt

    clean_lang = sanitize_untrusted_text(req.original_language, max_length=16) or "auto"
    clean_taluka = sanitize_untrusted_text(req.confirmed_taluka or "", max_length=64) or "Nanded"
    clean_locality = sanitize_untrusted_text(req.confirmed_locality or "", max_length=120) or "Unspecified Locality"
    clean_urgency = sanitize_untrusted_text(req.confirmed_urgency or "", max_length=24) or (
        cat_row.get("default_priority", "Medium") if cat_row else "Medium"
    )
    clean_summary = sanitize_untrusted_text(req.confirmed_summary or "", max_length=1000)
    is_sensitive = bool(cat_row.get("sensitive")) if cat_row else False
    is_hidden = bool(cat_row.get("identity_hiding")) if cat_row else False

    queued_record: Dict[str, Any] = {
        "grievance_id": grievance_id,
        "complaint_text": mask_pii(clean_text) if (is_sensitive or is_hidden) else clean_text,
        "original_language": clean_lang,
        "ai_summary": mask_pii(clean_summary) if clean_summary else None,
        "category_id": cat_row["category_id"] if cat_row else None,
        "department_id": cat_row["responsible_department_id"] if cat_row else None,
        "assigned_officer": cat_row.get("default_assignee") if cat_row else None,
        "broad_location_taluka": clean_taluka,
        "broad_location_locality": (
            "Protected Locality (Identity Hidden)" if (is_sensitive or is_hidden) else clean_locality
        ),
        "urgency": clean_urgency,
        "priority_score": 5.0,
        "status": "QUEUED",
        "sensitive": is_sensitive,
        "identity_hiding": is_hidden,
        "ai_confidence": 0.0,
        "policy_gate_reason": "Ticket accepted and queued for asynchronous 5-agent LangGraph triage.",
        "retrieved_case_ids": [],
        "sla_days": int(cat_row["sla_days"]) if cat_row else 7,
        "sla_breach_risk": False,
        "submission_date": sub_val,
    }
    store.insert_grievance(queued_record)
    if idem_key:
        store.save_idempotency_record(idem_key, grievance_id, payload_hash)

    job_payload = {
        "grievance_id": grievance_id,
        "payload": {
            "grievance_id": grievance_id,
            "complaint_text": clean_text,
            "original_language": clean_lang,
            "confirmed_category_id": req.confirmed_category_id,
            "confirmed_taluka": clean_taluka if req.confirmed_taluka else None,
            "confirmed_locality": clean_locality if req.confirmed_locality else None,
            "confirmed_urgency": req.confirmed_urgency,
            "confirmed_summary": clean_summary or None,
            "submission_date": sub_dt.isoformat(),
            "already_persisted": True,
        },
        "attempt": 0,
        "enqueued_at": datetime.now(timezone.utc).isoformat(),
    }

    try:
        await worker_runtime.enqueue(job_payload)
    except asyncio.QueueFull as exc:
        store.update_grievance(
            grievance_id,
            {"status": "DEAD_LETTER", "policy_gate_reason": "Ingestion queue at capacity; moved to DLQ."},
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="System ingestion queue is temporarily at capacity. Please retry shortly.",
        ) from exc

    await invalidate_grievance_caches(include_metadata=False)

    return JSONResponse(
        status_code=status.HTTP_202_ACCEPTED,
        content={
            "ticket_id": grievance_id,
            "grievance_id": grievance_id,
            "status": "QUEUED",
            "lifecycle_state": "QUEUED",
            "poll_url": f"/api/grievances/{grievance_id}/status",
            "idempotent_replay": False,
        },
    )


@router.get("/grievances/{grievance_id}/status")
@limiter.limit(settings.rate_limit_default)
def get_grievance_status(
    request: Request,
    grievance_id: str,
    optional_user: Optional[AuthenticatedUser] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Lightweight polling endpoint for async 202 citizen submissions (PII-masked publicly)."""
    gid = validate_grievance_id(grievance_id)
    store = get_store(db)
    row = store.get_grievance(gid)
    if not row:
        raise HTTPException(status_code=404, detail=f"Grievance '{gid}' not found.")

    raw_status = str(row.get("status") or "QUEUED").upper()
    is_terminal = raw_status in TERMINAL_STATUSES
    lifecycle = map_lifecycle_state(raw_status)

    resp: Dict[str, Any] = {
        "ticket_id": gid,
        "grievance_id": gid,
        "status": raw_status,
        "lifecycle_state": lifecycle,
        "is_terminal": is_terminal,
        "poll_url": f"/api/grievances/{gid}/status",
        "langfuse_trace_url": row.get("langfuse_trace_url"),
    }
    if is_terminal:
        enforce_public = optional_user is None
        resp["grievance"] = _serialize_grievance(row, store, public_view=enforce_public)
        wos = store.list_work_orders(grievance_id=gid)
        if wos:
            resp["work_order_id"] = wos[0].get("work_order_id")
            resp["work_orders"] = wos
    return resp


@router.get("/grievances/history")
@limiter.limit(settings.rate_limit_default)
def query_grievance_history(
    request: Request,
    q: Optional[str] = Query(default=None, max_length=500),
    category_id: Optional[str] = Query(default=None, max_length=32),
    taluka: Optional[str] = Query(default=None, max_length=64),
    limit: int = Query(default=25, ge=1, le=200),
    _current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): Query mock_grievance_history via semantic RAG or filters."""
    store = get_store(db)
    safe_q = sanitize_untrusted_text(q or "", max_length=500)
    if safe_q and not category_id and not taluka:
        vec = embed_text(safe_q)
        matches = retrieve_similar_history(store, vec, top_k=min(limit, 25))
        return {
            "mode": "semantic_rag",
            "count": len(matches),
            "note": "Historical cases are supporting evidence only.",
            "history": matches,
        }

    rows = store.list_history(category_id=category_id, taluka=taluka, q=safe_q or None, limit=limit)
    safe_rows = []
    for r in rows:
        item = dict(r)
        if item.get("identity_hiding"):
            item["complaint_text"] = mask_pii(item.get("complaint_text") or "")
            item["broad_location_locality"] = "Protected Locality"
        safe_rows.append(item)

    return {
        "mode": "filtered",
        "count": len(safe_rows),
        "note": "Historical cases are supporting evidence only.",
        "history": safe_rows,
    }


@router.get("/grievances")
@limiter.limit(settings.rate_limit_default)
def list_grievances(
    request: Request,
    status: Optional[str] = Query(default=None, max_length=32),
    sensitive: Optional[bool] = Query(default=None),
    sla_breach_risk: Optional[bool] = Query(default=None),
    public_view: bool = Query(default=False),
    _current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): List active grievances with PII masking enforced."""
    store = get_store(db)
    rows = store.list_grievances(
        status=status, sensitive=sensitive, sla_breach_risk=sla_breach_risk
    )
    return {
        "count": len(rows),
        "grievances": [_serialize_grievance(r, store, public_view=public_view) for r in rows],
    }


@router.get("/grievances/{grievance_id}")
@limiter.limit(settings.rate_limit_default)
def get_grievance(
    request: Request,
    grievance_id: str,
    public_view: bool = Query(default=False),
    optional_user: Optional[AuthenticatedUser] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Track single grievance by unique reference ID; enforces PII masking on public/sensitive views."""
    gid = validate_grievance_id(grievance_id)
    store = get_store(db)
    row = store.get_grievance(gid)
    if not row:
        raise HTTPException(status_code=404, detail=f"Grievance '{gid}' not found.")
    enforce_public = public_view or (optional_user is None)
    return {"grievance": _serialize_grievance(row, store, public_view=enforce_public)}


@router.patch("/grievances/{grievance_id}/assign")
@limiter.limit(settings.rate_limit_default)
async def assign_grievance(
    request: Request,
    grievance_id: str,
    req: AssignRequest,
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): Reassign department/officer and log derived JWT actor."""
    gid = validate_grievance_id(grievance_id)
    store = get_store(db)
    existing = store.get_grievance(gid)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Grievance '{gid}' not found.")

    dept = store.get_department(req.department_id)
    if not dept:
        raise HTTPException(status_code=400, detail=f"Unknown department_id '{req.department_id}'.")

    prev_dept = existing.get("department_id")
    prev_officer = existing.get("assigned_officer")
    clean_officer = sanitize_untrusted_text(req.assigned_officer, max_length=120)
    updates: Dict[str, Any] = {
        "department_id": req.department_id,
        "assigned_officer": clean_officer,
    }
    if existing.get("status") == "OPEN":
        updates["status"] = "IN_PROGRESS"

    updated = store.update_grievance(gid, updates)

    actor_type = "ADMIN" if current_user.role == "ADMIN" else "HUMAN_OFFICER"
    note_clean = sanitize_untrusted_text(req.note or "", max_length=500)
    record_audit_entry(
        store=store,
        grievance_id=gid,
        actor=actor_type,
        model_or_agent=f"{current_user.name} <{current_user.email}>",
        confidence=None,
        tool_or_action="reassign_department_officer",
        policy_rule_applied="HUMAN_ASSIGNMENT_OVERRIDE",
        reasoning=(
            f"Reassigned from {prev_dept} ({prev_officer}) to {req.department_id} "
            f"({clean_officer}). {note_clean}".strip()
        ),
    )
    await invalidate_grievance_caches(include_metadata=False)
    return {"grievance": _serialize_grievance(updated, store)}


@router.patch("/grievances/{grievance_id}/status")
@limiter.limit(settings.rate_limit_default)
async def update_grievance_status(
    request: Request,
    grievance_id: str,
    req: StatusUpdateRequest,
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): Update status with deterministic 403 sensitive guardrail."""
    gid = validate_grievance_id(grievance_id)
    store = get_store(db)
    existing = store.get_grievance(gid)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Grievance '{gid}' not found.")

    normalized_status = sanitize_untrusted_text(req.status, max_length=32).upper()
    if existing.get("sensitive") and (
        req.ai_auto_closed or normalized_status == "AUTO_RESOLVED"
    ):
        record_audit_entry(
            store=store,
            grievance_id=gid,
            actor="AI_SYSTEM",
            model_or_agent="policy_gate_guardrail",
            confidence=1.0,
            tool_or_action="block_sensitive_auto_close",
            policy_rule_applied="HARD_GUARDRAIL_NEVER_AUTO_CLOSE_SENSITIVE",
            reasoning=f"Blocked attempted AI auto-closure on sensitive grievance triggered by {current_user.email}.",
        )
        raise HTTPException(
            status_code=403,
            detail="Safety Guardrail: Sensitive grievances can NEVER be auto-closed.",
        )

    updates: Dict[str, Any] = {"status": normalized_status}
    clean_res = None
    if req.resolution_text is not None:
        clean_res = sanitize_untrusted_text(req.resolution_text, max_length=2000)
        updates["resolution_text"] = clean_res
    updated = store.update_grievance(gid, updates)

    actor_type = "ADMIN" if current_user.role == "ADMIN" else "HUMAN_OFFICER"
    record_audit_entry(
        store=store,
        grievance_id=gid,
        actor=actor_type,
        model_or_agent=f"{current_user.name} <{current_user.email}>",
        confidence=None,
        tool_or_action="update_grievance_status",
        policy_rule_applied="OFFICER_STATUS_TRANSITION",
        reasoning=(
            f"Status updated {existing.get('status')} -> {normalized_status}. "
            f"{clean_res or ''}".strip()
        ),
    )
    await invalidate_grievance_caches(include_metadata=False)
    return {"grievance": _serialize_grievance(updated, store)}


@router.post("/grievances/{grievance_id}/dispute")
@limiter.limit(settings.rate_limit_submit)
async def dispute_grievance(
    request: Request,
    grievance_id: str,
    req: DisputeRequest,
    db: Session = Depends(get_db),
):
    """Public Citizen dispute loop: validates matching reference ID, escalates and logs under CITIZEN."""
    gid = validate_grievance_id(grievance_id)
    store = get_store(db)
    existing = store.get_grievance(gid)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Grievance '{gid}' not found.")

    safe_reason = mask_pii(sanitize_untrusted_text(req.reason, max_length=1500))
    if len(safe_reason) < 5:
        raise HTTPException(status_code=400, detail="Dispute reason must be at least 5 characters.")

    updated = store.update_grievance(
        gid,
        {
            "status": "DISPUTED_REOPENED",
            "sla_breach_risk": True,
            "sla_alert_reason": f"Citizen dispute reopened case: {safe_reason}",
            "policy_gate_reason": f"Citizen disputed outcome ({safe_reason}); mandatory human review.",
        },
    )

    dept = store.get_department(existing.get("department_id", ""))
    esc_wo = dispatch_work_order(store, updated, dept, action_type="ESCALATION")

    record_audit_entry(
        store=store,
        grievance_id=gid,
        actor="CITIZEN",
        model_or_agent="citizen_dispute_portal",
        confidence=None,
        tool_or_action="citizen_dispute_reopen_and_escalate",
        policy_rule_applied="CITIZEN_DISPUTE_MANDATORY_ESCALATION",
        reasoning=(
            f"Citizen reopened {gid} as DISPUTED_REOPENED; flagged sla_breach_risk=True "
            f"and created ESCALATION work-order {esc_wo['work_order_id']}."
        ),
    )

    await invalidate_grievance_caches(include_metadata=False)

    return {
        "grievance": _serialize_grievance(updated, store, public_view=True),
        "escalation_work_order": esc_wo,
    }
