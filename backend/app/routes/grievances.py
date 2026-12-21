"""Grievance routes: citizen intake/tracking/dispute (public) and officer review/routing (RBAC)."""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.agents.action_agent import dispatch_work_order, record_audit_entry
from app.agents.graph import run_grievance_pipeline
from app.agents.intake import extract_grievance_draft
from app.agents.rag_cluster import retrieve_similar_history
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


@router.post("/grievances")
@limiter.limit(settings.rate_limit_submit)
def submit_grievance(
    request: Request,
    req: GrievanceCreateRequest,
    db: Session = Depends(get_db),
):
    """Public Stage 2: Execute 5-agent LangGraph pipeline after citizen confirmation."""
    clean_text = sanitize_untrusted_text(req.complaint_text, max_length=4000)
    if len(clean_text) < 3:
        raise HTTPException(status_code=400, detail="Complaint text is too short after sanitization.")

    store = get_store(db)
    if req.confirmed_category_id and not store.get_category(req.confirmed_category_id):
        raise HTTPException(
            status_code=400,
            detail=f"Unknown category_id '{req.confirmed_category_id}'.",
        )
    grievance_id = f"GRV-2026-{uuid.uuid4().hex[:6].upper()}"
    sub_dt = datetime.now(timezone.utc) - timedelta(hours=req.simulated_hours_ago or 0)

    try:
        final_state = run_grievance_pipeline(
            payload={
                "grievance_id": grievance_id,
                "complaint_text": clean_text,
                "original_language": sanitize_untrusted_text(req.original_language, max_length=16) or "auto",
                "confirmed_category_id": req.confirmed_category_id,
                "confirmed_taluka": sanitize_untrusted_text(req.confirmed_taluka or "", max_length=64) or None,
                "confirmed_locality": sanitize_untrusted_text(req.confirmed_locality or "", max_length=120) or None,
                "confirmed_urgency": req.confirmed_urgency,
                "confirmed_summary": sanitize_untrusted_text(req.confirmed_summary or "", max_length=1000) or None,
                "submission_date": sub_dt,
            },
            store=store,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "grievance": _serialize_grievance(final_state["grievance"], store, public_view=True),
        "work_order_id": final_state.get("work_order_id"),
        "work_orders": final_state.get("work_orders", []),
        "langfuse_trace_url": final_state.get("langfuse_trace_url"),
        "trace_id": final_state.get("trace_id"),
        "trace_spans": final_state.get("trace_spans", []),
    }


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
def assign_grievance(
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
    return {"grievance": _serialize_grievance(updated, store)}


@router.patch("/grievances/{grievance_id}/status")
@limiter.limit(settings.rate_limit_default)
def update_grievance_status(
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
    return {"grievance": _serialize_grievance(updated, store)}


@router.post("/grievances/{grievance_id}/dispute")
@limiter.limit(settings.rate_limit_submit)
def dispute_grievance(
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

    return {
        "grievance": _serialize_grievance(updated, store, public_view=True),
        "escalation_work_order": esc_wo,
    }
