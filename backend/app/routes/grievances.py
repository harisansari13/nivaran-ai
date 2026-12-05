"""Grievance routes: draft (text/audio), submit pipeline, history, assign, status, dispute."""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.agents.action_agent import dispatch_work_order, record_audit_entry
from app.agents.graph import run_grievance_pipeline
from app.agents.intake import extract_grievance_draft
from app.agents.rag_cluster import retrieve_similar_history
from app.database import DataStore, get_db, get_store
from app.utils import embed_text, mask_pii

router = APIRouter(prefix="/api", tags=["Grievances"])


class GrievanceCreateRequest(BaseModel):
    complaint_text: str = Field(..., min_length=3)
    original_language: str = Field(default="auto")
    confirmed_category_id: Optional[str] = None
    confirmed_taluka: Optional[str] = None
    confirmed_locality: Optional[str] = None
    confirmed_urgency: Optional[str] = None
    confirmed_summary: Optional[str] = None
    simulated_hours_ago: Optional[int] = Field(default=0, ge=0, le=720)


class AssignRequest(BaseModel):
    department_id: str
    assigned_officer: str
    officer_name: str = "District Nodal Officer"
    note: Optional[str] = None


class StatusUpdateRequest(BaseModel):
    status: str
    resolution_text: Optional[str] = None
    officer_name: str = "Review Officer"
    ai_auto_closed: bool = False


class DisputeRequest(BaseModel):
    reason: str = Field(..., min_length=5)
    citizen_label: str = "Citizen"


def _serialize_grievance(
    row: Dict[str, Any],
    store: DataStore,
    public_view: bool = False,
) -> Dict[str, Any]:
    """Return grievance dict without embedding vector, enforcing identity_hiding masking."""
    data = {k: v for k, v in row.items() if k != "embedding"}
    hide = bool(data.get("identity_hiding")) or public_view
    if hide:
        data["complaint_text"] = mask_pii(data.get("complaint_text") or "")
        data["broad_location_locality"] = "Protected Locality (Identity Hidden)"
    data["ai_summary"] = mask_pii(data.get("ai_summary") or "")

    dept = store.get_department(data.get("department_id", ""))
    cat = store.get_category(data.get("category_id", ""))
    data["department_name"] = dept["department_name"] if dept else data.get("department_id")
    data["category"] = cat["category"] if cat else data.get("category_id")
    data["subcategory"] = cat.get("subcategory", "") if cat else ""
    data["sla_disclaimer"] = "Demo SLA value from HackFusion 4.0 dataset"
    return data


@router.post("/grievances/draft")
async def create_grievance_draft(request: Request, db: Session = Depends(get_db)):
    """
    Citizen Confirmation Gate (Stage 1):
    Accepts JSON ({complaint_text, original_language}) OR multipart/form-data (text or audio file).
    Returns structured draft + missing_details + policy preview before ticket creation.
    """
    content_type = request.headers.get("content-type", "")
    complaint_text = ""
    original_language = "auto"
    audio_bytes: Optional[bytes] = None
    audio_mime: Optional[str] = None

    if "multipart/form-data" in content_type or "application/x-www-form-urlencoded" in content_type:
        form = await request.form()
        complaint_text = str(form.get("complaint_text") or "").strip()
        original_language = str(form.get("original_language") or "auto").strip()
        audio_file = form.get("audio")
        if audio_file is not None and hasattr(audio_file, "read"):
            audio_bytes = await audio_file.read()
            audio_mime = getattr(audio_file, "content_type", None) or "audio/webm"
    else:
        body = await request.json()
        complaint_text = str(body.get("complaint_text") or "").strip()
        original_language = str(body.get("original_language") or "auto").strip()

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
def submit_grievance(req: GrievanceCreateRequest, db: Session = Depends(get_db)):
    """Stage 2: Execute 5-agent LangGraph pipeline after citizen confirmation."""
    store = get_store(db)
    grievance_id = f"GRV-2026-{uuid.uuid4().hex[:6].upper()}"
    sub_dt = datetime.now(timezone.utc) - timedelta(hours=req.simulated_hours_ago or 0)

    try:
        final_state = run_grievance_pipeline(
            payload={
                "grievance_id": grievance_id,
                "complaint_text": req.complaint_text,
                "original_language": req.original_language,
                "confirmed_category_id": req.confirmed_category_id,
                "confirmed_taluka": req.confirmed_taluka,
                "confirmed_locality": req.confirmed_locality,
                "confirmed_urgency": req.confirmed_urgency,
                "confirmed_summary": req.confirmed_summary,
                "submission_date": sub_dt,
            },
            store=store,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "grievance": _serialize_grievance(final_state["grievance"], store),
        "work_order_id": final_state.get("work_order_id"),
        "work_orders": final_state.get("work_orders", []),
        "langfuse_trace_url": final_state.get("langfuse_trace_url"),
        "trace_id": final_state.get("trace_id"),
        "trace_spans": final_state.get("trace_spans", []),
    }


@router.get("/grievances/history")
def query_grievance_history(
    q: Optional[str] = Query(default=None),
    category_id: Optional[str] = Query(default=None),
    taluka: Optional[str] = Query(default=None),
    limit: int = Query(default=25, ge=1, le=200),
    db: Session = Depends(get_db),
):
    """Query mock_grievance_history via semantic RAG or structured filters."""
    store = get_store(db)
    if q and q.strip() and not category_id and not taluka:
        vec = embed_text(q.strip())
        matches = retrieve_similar_history(store, vec, top_k=min(limit, 25))
        return {
            "mode": "semantic_rag",
            "count": len(matches),
            "note": "Historical cases are supporting evidence only.",
            "history": matches,
        }

    rows = store.list_history(category_id=category_id, taluka=taluka, q=q, limit=limit)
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
def list_grievances(
    status: Optional[str] = Query(default=None),
    sensitive: Optional[bool] = Query(default=None),
    sla_breach_risk: Optional[bool] = Query(default=None),
    public_view: bool = Query(default=False),
    db: Session = Depends(get_db),
):
    """List active grievances with PII masking enforced when identity_hiding=True."""
    store = get_store(db)
    rows = store.list_grievances(
        status=status, sensitive=sensitive, sla_breach_risk=sla_breach_risk
    )
    return {
        "count": len(rows),
        "grievances": [_serialize_grievance(r, store, public_view=public_view) for r in rows],
    }


@router.get("/grievances/{grievance_id}")
def get_grievance(
    grievance_id: str,
    public_view: bool = Query(default=False),
    db: Session = Depends(get_db),
):
    """Fetch a single grievance record by ID with PII masking enforced."""
    store = get_store(db)
    row = store.get_grievance(grievance_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Grievance '{grievance_id}' not found.")
    return {"grievance": _serialize_grievance(row, store, public_view=public_view)}


@router.patch("/grievances/{grievance_id}/assign")
def assign_grievance(
    grievance_id: str, req: AssignRequest, db: Session = Depends(get_db)
):
    """Reassign department/officer and log under HUMAN_OFFICER."""
    store = get_store(db)
    existing = store.get_grievance(grievance_id)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Grievance '{grievance_id}' not found.")

    dept = store.get_department(req.department_id)
    if not dept:
        raise HTTPException(status_code=400, detail=f"Unknown department_id '{req.department_id}'.")

    prev_dept = existing.get("department_id")
    prev_officer = existing.get("assigned_officer")
    updates: Dict[str, Any] = {
        "department_id": req.department_id,
        "assigned_officer": req.assigned_officer,
    }
    if existing.get("status") == "OPEN":
        updates["status"] = "IN_PROGRESS"

    updated = store.update_grievance(grievance_id, updates)

    record_audit_entry(
        store=store,
        grievance_id=grievance_id,
        actor="HUMAN_OFFICER",
        model_or_agent=req.officer_name,
        confidence=None,
        tool_or_action="reassign_department_officer",
        policy_rule_applied="HUMAN_ASSIGNMENT_OVERRIDE",
        reasoning=(
            f"Reassigned from {prev_dept} ({prev_officer}) to {req.department_id} "
            f"({req.assigned_officer}). {req.note or ''}".strip()
        ),
    )
    return {"grievance": _serialize_grievance(updated, store)}


@router.patch("/grievances/{grievance_id}/status")
def update_grievance_status(
    grievance_id: str, req: StatusUpdateRequest, db: Session = Depends(get_db)
):
    """Update status/resolution_text with sensitive guardrail and HUMAN_OFFICER audit log."""
    store = get_store(db)
    existing = store.get_grievance(grievance_id)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Grievance '{grievance_id}' not found.")

    normalized_status = req.status.strip().upper()
    if existing.get("sensitive") and (
        req.ai_auto_closed or normalized_status == "AUTO_RESOLVED"
    ):
        record_audit_entry(
            store=store,
            grievance_id=grievance_id,
            actor="AI_SYSTEM",
            model_or_agent="policy_gate_guardrail",
            confidence=1.0,
            tool_or_action="block_sensitive_auto_close",
            policy_rule_applied="HARD_GUARDRAIL_NEVER_AUTO_CLOSE_SENSITIVE",
            reasoning="Blocked attempted AI auto-closure on sensitive grievance.",
        )
        raise HTTPException(
            status_code=403,
            detail="Safety Guardrail: Sensitive grievances can NEVER be auto-closed.",
        )

    updates: Dict[str, Any] = {"status": normalized_status}
    if req.resolution_text is not None:
        updates["resolution_text"] = req.resolution_text
    updated = store.update_grievance(grievance_id, updates)

    record_audit_entry(
        store=store,
        grievance_id=grievance_id,
        actor="HUMAN_OFFICER",
        model_or_agent=req.officer_name,
        confidence=None,
        tool_or_action="update_grievance_status",
        policy_rule_applied="OFFICER_STATUS_TRANSITION",
        reasoning=(
            f"Status updated {existing.get('status')} -> {normalized_status}. "
            f"{req.resolution_text or ''}".strip()
        ),
    )
    return {"grievance": _serialize_grievance(updated, store)}


@router.post("/grievances/{grievance_id}/dispute")
def dispute_grievance(
    grievance_id: str, req: DisputeRequest, db: Session = Depends(get_db)
):
    """Citizen dispute loop: sets DISPUTED_REOPENED, flags sla_breach_risk, creates ESCALATION work-order."""
    store = get_store(db)
    existing = store.get_grievance(grievance_id)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Grievance '{grievance_id}' not found.")

    safe_reason = mask_pii(req.reason)
    updated = store.update_grievance(
        grievance_id,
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
        grievance_id=grievance_id,
        actor="CITIZEN",
        model_or_agent="citizen_dispute_portal",
        confidence=None,
        tool_or_action="citizen_dispute_reopen_and_escalate",
        policy_rule_applied="CITIZEN_DISPUTE_MANDATORY_ESCALATION",
        reasoning=(
            f"Citizen reopened {grievance_id} as DISPUTED_REOPENED; flagged sla_breach_risk=True "
            f"and created ESCALATION work-order {esc_wo['work_order_id']}."
        ),
    )

    return {
        "grievance": _serialize_grievance(updated, store),
        "escalation_work_order": esc_wo,
    }
