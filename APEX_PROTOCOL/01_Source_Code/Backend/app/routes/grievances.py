"""Grievance routes: non-blocking HTTP 202 async intake, status polling, tracking, dispute & RBAC routing."""

import asyncio
import hashlib
import json
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.agents.action_agent import dispatch_work_order, record_audit_entry
from app.agents.intake import _parse_llm_json_payload, extract_grievance_draft
from app.agents.rag_cluster import retrieve_similar_history
from app.cache import (
    CACHE_KEY_CATEGORIES,
    cache_get_json,
    cache_set_json,
    invalidate_grievance_caches,
    reserve_idempotency_key_redis,
)
from app.config import get_settings
from app.database import DataStore, get_db, get_genai_client, get_store, utcnow
from app.security import (
    AuthenticatedUser,
    enforce_department_scope,
    filter_grievances_for_user,
    get_optional_user,
    limiter,
    require_roles,
    sanitize_untrusted_text,
    settings,
    validate_grievance_id,
    wrap_untrusted_for_llm,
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
    # Optional Phase 1 AI snapshot for override telemetry
    ai_predicted_category: Optional[str] = Field(default=None, max_length=64)
    ai_predicted_department: Optional[str] = Field(default=None, max_length=64)
    ai_predicted_priority: Optional[str] = Field(default=None, max_length=24)
    detected_language: Optional[str] = Field(default=None, max_length=16)


class AssignRequest(BaseModel):
    department_id: str = Field(..., min_length=2, max_length=64)
    assigned_officer: str = Field(..., min_length=2, max_length=120)
    officer_name: Optional[str] = Field(default=None, max_length=120)
    note: Optional[str] = Field(default=None, max_length=500)
    category_id: Optional[str] = Field(default=None, max_length=32)
    urgency: Optional[str] = Field(default=None, max_length=24)


class StatusUpdateRequest(BaseModel):
    status: str = Field(..., min_length=2, max_length=32)
    resolution_text: Optional[str] = Field(default=None, max_length=2000)
    corrective_action_note: Optional[str] = Field(default=None, max_length=500)
    work_order_ref: Optional[str] = Field(default=None, max_length=64)
    proof_photo_url: Optional[str] = Field(default=None, max_length=350000)
    confirm_premature_override: bool = False
    closure_warning: Optional[str] = Field(default=None, max_length=500)
    ai_draft_used: bool = False
    officer_name: Optional[str] = Field(default=None, max_length=120)
    ai_auto_closed: bool = False


class CheckClosureRequest(BaseModel):
    corrective_action_note: str = Field(default="", max_length=500)
    work_order_ref: Optional[str] = Field(default=None, max_length=64)
    proof_photo_url: Optional[str] = Field(default=None, max_length=350000)


class DisputeRequest(BaseModel):
    reason: str = Field(..., min_length=5, max_length=1500)
    citizen_label: str = Field(default="Citizen", max_length=80)


class VerifyOutcomeRequest(BaseModel):
    verified: bool
    feedback: Optional[str] = Field(default=None, max_length=1000)


_SAFE_IMAGE_DATA_URL_RE = re.compile(
    r"^data:image/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$",
    re.IGNORECASE,
)


def _validate_proof_photo_url(raw_url: Optional[str]) -> Optional[str]:
    cleaned = (raw_url or "").strip()
    if not cleaned:
        return None
    if len(cleaned) > 350000:
        raise HTTPException(
            status_code=400,
            detail="After-Work Proof Photo exceeds maximum 350 KB limit.",
        )
    lowered = cleaned.lower()
    if lowered.startswith(("https://", "http://")):
        return sanitize_untrusted_text(cleaned, max_length=2048)
    if _SAFE_IMAGE_DATA_URL_RE.match(cleaned):
        return cleaned
    raise HTTPException(
        status_code=400,
        detail="Invalid After-Work Proof Photo URL (must be http(s):// or a valid PNG/JPEG/WEBP image upload).",
    )


_GENERIC_CLOSURE_REPLIES = {
    "done",
    "closed",
    "resolved",
    "fixed",
    "ok",
    "okay",
    "completed",
    "issue resolved",
    "problem solved",
    "solved",
    "na",
    "n/a",
    "test",
}
_CLOSURE_ACTION_VERBS = {
    "repaired", "replaced", "restored", "cleared", "cleaned", "fixed", "installed",
    "inspected", "dispatched", "tested", "resolved", "patched", "sealed", "connected",
    "sanitized", "fogging", "removed", "verified", "team", "crew", "engineer", "completed",
}
_PHYSICAL_CIVIC_CATEGORIES = {
    "Roads and Infrastructure",
    "Water Supply",
    "Sanitation and Waste",
    "Drainage and Flooding",
    "Street Lighting and Electricity",
}


def evaluate_premature_closure(
    *,
    complaint_text: str,
    category_name: str,
    corrective_action_note: str,
    work_order_ref: Optional[str],
    proof_photo_url: Optional[str],
) -> Dict[str, Any]:
    """Check whether officer's Corrective Action Taken is substantive vs vague/premature."""
    note_clean = sanitize_untrusted_text(corrective_action_note, max_length=500)
    normalized = re.sub(r"[.!?\s]+", " ", note_clean.lower()).strip()
    words = [w for w in re.findall(r"[A-Za-z\u0900-\u097F0-9]+", normalized) if len(w) >= 2]
    missing_points: List[str] = []

    is_generic = normalized in _GENERIC_CLOSURE_REPLIES
    if is_generic:
        missing_points.append("Avoid generic one-word closures ('done'/'closed'); specify exact corrective work performed.")
    if len(note_clean) < 20 or len(words) < 4:
        missing_points.append("Provide at least a specific sentence describing the field action taken.")

    complaint_tokens = {
        w for w in re.findall(r"[A-Za-z\u0900-\u097F]{3,}", (complaint_text or "").lower())
        if w not in {"the", "and", "for", "from", "with", "near", "since", "this", "that"}
    }
    note_tokens = set(re.findall(r"[A-Za-z\u0900-\u097F]{3,}", normalized))
    has_action_verb = bool(note_tokens & _CLOSURE_ACTION_VERBS)
    has_relevance = bool(note_tokens & complaint_tokens) or has_action_verb

    if not is_generic and words and not has_relevance:
        missing_points.append(
            f"Clarify how the action directly resolves the reported '{category_name}' issue."
        )

    if (
        category_name in _PHYSICAL_CIVIC_CATEGORIES
        and not proof_photo_url
        and not (work_order_ref or "").strip()
    ):
        missing_points.append(
            "Consider attaching an After-Work Proof Photo or Work-Order reference for physical field repairs."
        )

    live_settings = get_settings()
    genai_client = None if live_settings.is_benchmark_mock else get_genai_client()
    if genai_client is not None and not is_generic and len(note_clean) >= 10:
        try:
            prompt = (
                "Check if an officer's closure reply substantively answers the citizen complaint. "
                "Return strict JSON: {\"adequate\": bool, \"warning\": string|null, \"missing_points\": [string]}.\n"
                f"Category: {category_name}\n"
                f"Complaint: {wrap_untrusted_for_llm(complaint_text[:600])}\n"
                f"Proposed Closure Note: {wrap_untrusted_for_llm(note_clean)}"
            )
            resp = genai_client.models.generate_content(
                model=live_settings.gemini_model,
                contents=[prompt],
                config={"response_mime_type": "application/json"},
            )
            parsed = _parse_llm_json_payload(getattr(resp, "text", "") or "")
            llm_adequate = bool(parsed.get("adequate", True))
            llm_warn = parsed.get("warning")
            llm_missing = [str(x).strip() for x in (parsed.get("missing_points") or []) if str(x).strip()]
            combined_missing = list(dict.fromkeys([*missing_points, *llm_missing]))
            if not llm_adequate or is_generic or len(note_clean) < 20 or not has_relevance:
                return {
                    "adequate": False,
                    "warning": str(llm_warn or "Closure note appears incomplete for the citizen complaint."),
                    "missing_points": combined_missing,
                }
        except Exception:
            pass

    blocking_issues = is_generic or len(note_clean) < 20 or len(words) < 4 or not has_relevance
    warning = (
        "Premature Closure Warning: Proposed note looks too brief or generic to prove substantive resolution."
        if blocking_issues
        else None
    )
    return {
        "adequate": not blocking_issues,
        "warning": warning,
        "missing_points": missing_points,
    }


def _build_ai_disclosure(data: Dict[str, Any], cat: Optional[Dict[str, Any]], dept: Optional[Dict[str, Any]]) -> str:
    """Return a plain-language, PII-free disclosure explaining AI assistance and human accountability."""
    dept_label = (
        dept.get("department_name")
        if dept
        else (cat.get("category") if cat else data.get("category_id") or "the relevant department")
    )
    conf_pct = round(float(data.get("ai_confidence") or 0.0) * 100)
    if conf_pct > 0:
        return (
            f"AI assisted routing to {dept_label} (Confidence: {conf_pct}%) based on complaint text "
            f"and deterministic Policy Master rules. A human officer remains accountable for final resolution."
        )
    return (
        f"Queued for AI-assisted triage and routing to {dept_label} under deterministic Policy Master rules. "
        f"A human officer remains accountable for final resolution."
    )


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
    if data.get("corrective_action_note"):
        data["corrective_action_note"] = mask_pii(data.get("corrective_action_note") or "")
    if data.get("citizen_feedback"):
        data["citizen_feedback"] = mask_pii(data.get("citizen_feedback") or "")
    if data.get("policy_gate_reason"):
        data["policy_gate_reason"] = mask_pii(data.get("policy_gate_reason") or "")
    if data.get("sla_alert_reason"):
        data["sla_alert_reason"] = mask_pii(data.get("sla_alert_reason") or "")

    dept = store.get_department(data.get("department_id", ""))
    cat = store.get_category(data.get("category_id", ""))
    data["department_name"] = dept["department_name"] if dept else data.get("department_id")
    data["category"] = cat["category"] if cat else data.get("category_id")
    data["subcategory"] = cat.get("subcategory", "") if cat else ""
    data["sla_disclaimer"] = "Demo SLA value from HackFusion 4.0 dataset"
    data["ai_disclosure"] = _build_ai_disclosure(data, cat, dept)
    data["citizen_verified"] = bool(data.get("citizen_verified")) or (
        str(data.get("status") or "").upper() == "VERIFIED_RESOLVED"
    )
    data["human_overridden"] = bool(data.get("human_overridden"))
    if not isinstance(data.get("override_fields"), list):
        data["override_fields"] = []
    if data.get("escalation_level") is None:
        st_up = str(data.get("status") or "").upper()
        if st_up == "DISPUTED_REOPENED":
            data["escalation_level"] = 2
        elif data.get("sla_breach_risk"):
            data["escalation_level"] = 1
        else:
            data["escalation_level"] = 0
    else:
        data["escalation_level"] = int(data["escalation_level"])
    data["ai_draft_used"] = bool(data.get("ai_draft_used"))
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
            all_cats = await asyncio.to_thread(store.list_categories)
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
        existing_idem = await asyncio.to_thread(store.get_idempotency_record, idem_key)
        if existing_idem:
            existing_gid = existing_idem["grievance_id"]
            existing_grv = await asyncio.to_thread(store.get_grievance, existing_gid)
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
            existing_grv = await asyncio.to_thread(store.get_grievance, reserved_gid)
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

    ai_pred_cat = sanitize_untrusted_text(req.ai_predicted_category or "", max_length=64) or None
    ai_pred_dept = sanitize_untrusted_text(req.ai_predicted_department or "", max_length=64) or None
    ai_pred_prio = sanitize_untrusted_text(req.ai_predicted_priority or "", max_length=24) or None
    det_lang = sanitize_untrusted_text(req.detected_language or "", max_length=16) or None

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
        "ai_predicted_category": ai_pred_cat,
        "ai_predicted_department": ai_pred_dept,
        "ai_predicted_priority": ai_pred_prio,
        "detected_language": det_lang or clean_lang,
    }
    if idem_key:
        saved_idem = await asyncio.to_thread(
            store.save_idempotency_record, idem_key, grievance_id, payload_hash
        )
        stored_gid = str(saved_idem.get("grievance_id") or grievance_id)
        if stored_gid != grievance_id:
            existing_grv = await asyncio.to_thread(store.get_grievance, stored_gid)
            existing_status = (existing_grv or {}).get("status", "QUEUED")
            return JSONResponse(
                status_code=status.HTTP_202_ACCEPTED,
                content={
                    "ticket_id": stored_gid,
                    "grievance_id": stored_gid,
                    "status": existing_status,
                    "lifecycle_state": map_lifecycle_state(existing_status),
                    "poll_url": f"/api/grievances/{stored_gid}/status",
                    "idempotent_replay": True,
                },
            )

    await asyncio.to_thread(store.insert_grievance, queued_record)

    # Extension 03: Automatically decompose multi-department grievances into linked DAG tasks
    try:
        from app.ext3_tasks import decompose_grievance_tasks

        await asyncio.to_thread(
            decompose_grievance_tasks,
            grievance_id,
            clean_text,
            base_deadline_days=int(cat_row["sla_days"]) if cat_row else 3,
            store=store,
        )
    except Exception:
        pass

    # Extension 07: Initialize escalation tracking preserving original filing timestamp
    try:
        from app.ext7_escalations import ensure_case_initialized

        await asyncio.to_thread(
            ensure_case_initialized,
            grievance_id,
            created_at=sub_dt.isoformat(),
            initial_deadline=(sub_dt + timedelta(days=int(cat_row["sla_days"]) if cat_row else 7)).isoformat(),
            status="QUEUED",
        )
    except Exception:
        pass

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
            "ai_predicted_category": ai_pred_cat,
            "ai_predicted_department": ai_pred_dept,
            "ai_predicted_priority": ai_pred_prio,
            "detected_language": det_lang,
            "submission_date": sub_dt.isoformat(),
            "already_persisted": True,
        },
        "attempt": 0,
        "enqueued_at": datetime.now(timezone.utc).isoformat(),
    }

    try:
        await worker_runtime.enqueue(job_payload)
    except asyncio.QueueFull as exc:
        await asyncio.to_thread(store.update_grievance,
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
    if optional_user is not None:
        enforce_department_scope(optional_user, row.get("department_id"))

    raw_status = str(row.get("status") or "QUEUED").upper()
    is_terminal = raw_status in TERMINAL_STATUSES
    lifecycle = map_lifecycle_state(raw_status)

    dept = store.get_department(row.get("department_id", ""))
    cat = store.get_category(row.get("category_id", ""))
    resp: Dict[str, Any] = {
        "ticket_id": gid,
        "grievance_id": gid,
        "status": raw_status,
        "lifecycle_state": lifecycle,
        "is_terminal": is_terminal,
        "poll_url": f"/api/grievances/{gid}/status",
        "langfuse_trace_url": row.get("langfuse_trace_url"),
        "ai_disclosure": _build_ai_disclosure(row, cat, dept),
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
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): List active grievances scoped by officer department & PII masking."""
    store = get_store(db)
    rows = store.list_grievances(
        status=status, sensitive=sensitive, sla_breach_risk=sla_breach_risk
    )
    scoped_rows = filter_grievances_for_user(current_user, rows)
    return {
        "count": len(scoped_rows),
        "department_scope": current_user.department_id or "ALL",
        "grievances": [_serialize_grievance(r, store, public_view=public_view) for r in scoped_rows],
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
    if optional_user is not None:
        enforce_department_scope(optional_user, row.get("department_id"))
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
    enforce_department_scope(current_user, existing.get("department_id"))

    dept = store.get_department(req.department_id)
    if not dept:
        raise HTTPException(status_code=400, detail=f"Unknown department_id '{req.department_id}'.")

    prev_dept = existing.get("department_id")
    prev_officer = existing.get("assigned_officer")
    prev_cat = existing.get("category_id")
    prev_urgency = existing.get("urgency")
    clean_officer = sanitize_untrusted_text(req.assigned_officer, max_length=120)
    updates: Dict[str, Any] = {
        "department_id": req.department_id,
        "assigned_officer": clean_officer,
    }
    cat_note = ""
    if req.category_id:
        cat_override = store.get_category(req.category_id)
        if not cat_override:
            raise HTTPException(status_code=400, detail=f"Unknown category_id '{req.category_id}'.")
        updates["category_id"] = req.category_id
        if req.category_id != prev_cat:
            cat_note = f" Category changed {prev_cat} -> {req.category_id}."
            if cat_override.get("sensitive"):
                updates["sensitive"] = True
                updates["identity_hiding"] = bool(cat_override.get("identity_hiding"))
    if req.urgency:
        updates["urgency"] = sanitize_untrusted_text(req.urgency, max_length=24)

    existing_override_fields = list(existing.get("override_fields") or [])
    new_overrides = list(existing_override_fields)
    if req.department_id != (existing.get("ai_predicted_department") or prev_dept):
        if "department" not in new_overrides:
            new_overrides.append("department")
    if req.category_id and req.category_id != (existing.get("ai_predicted_category") or prev_cat):
        if "category" not in new_overrides:
            new_overrides.append("category")
    if req.urgency and req.urgency.lower() != str(existing.get("ai_predicted_priority") or prev_urgency or "").lower():
        if "priority" not in new_overrides:
            new_overrides.append("priority")
    if clean_officer != prev_officer and "assigned_officer" not in new_overrides:
        new_overrides.append("assigned_officer")

    if new_overrides:
        updates["human_overridden"] = True
        updates["override_fields"] = new_overrides
        updates["override_source"] = "OFFICER_PANEL"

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
            f"({clean_officer}).{cat_note} {note_clean}".strip()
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
    """Protected (OFFICER/ADMIN): Update status with deterministic 403 sensitive guardrail & two-key accountability."""
    gid = validate_grievance_id(grievance_id)
    store = get_store(db)
    existing = store.get_grievance(gid)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Grievance '{gid}' not found.")
    enforce_department_scope(current_user, existing.get("department_id"))

    normalized_status = sanitize_untrusted_text(req.status, max_length=32).upper()
    if existing.get("sensitive") and (
        req.ai_auto_closed or normalized_status in {"AUTO_RESOLVED", "PROPOSED_RESOLUTION"}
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
    clean_action_note = sanitize_untrusted_text(req.corrective_action_note or "", max_length=500)
    clean_wo_ref = sanitize_untrusted_text(req.work_order_ref or "", max_length=64)
    clean_proof = _validate_proof_photo_url(req.proof_photo_url)

    if req.resolution_text is not None:
        clean_res = mask_pii(sanitize_untrusted_text(req.resolution_text, max_length=2000))

    if normalized_status in {"RESOLVED", "VERIFIED_RESOLVED", "CLOSED"}:
        from app.ext3_tasks import get_incomplete_tasks

        incomplete_tasks = get_incomplete_tasks(gid)
        if incomplete_tasks:
            summary = ", ".join(
                f"{t['task_id']} ({t['title']} - {t['status']})" for t in incomplete_tasks
            )
            raise HTTPException(
                status_code=409,
                detail=f"Cannot close grievance '{gid}': incomplete linked task(s) remain: {summary}",
            )

    if normalized_status == "RESOLVED":
        effective_note = clean_action_note or (clean_res or "")
        if len(effective_note.strip()) < 5:
            raise HTTPException(
                status_code=400,
                detail="Corrective Action Taken note (minimum 5 characters) is required to mark a grievance resolved.",
            )
        masked_note = mask_pii(effective_note)
        updates["corrective_action_note"] = masked_note[:500]
        updates["resolution_text"] = clean_res or masked_note
        updates["resolved_by"] = f"{current_user.name} <{current_user.email}>"
        updates["ai_draft_used"] = bool(req.ai_draft_used)
        if clean_wo_ref:
            updates["work_order_ref"] = clean_wo_ref
        if clean_proof:
            updates["proof_photo_url"] = clean_proof
        if req.confirm_premature_override and req.closure_warning:
            updates["closure_warning"] = sanitize_untrusted_text(req.closure_warning, max_length=500)
        clean_res = updates["resolution_text"]
    elif clean_res is not None:
        updates["resolution_text"] = clean_res

    updated = store.update_grievance(gid, updates)

    actor_type = "ADMIN" if current_user.role == "ADMIN" else "HUMAN_OFFICER"
    override_note = (
        " [Officer confirmed premature-closure override]"
        if req.confirm_premature_override
        else ""
    )
    record_audit_entry(
        store=store,
        grievance_id=gid,
        actor=actor_type,
        model_or_agent=f"{current_user.name} <{current_user.email}>",
        confidence=None,
        tool_or_action="update_grievance_status",
        policy_rule_applied=(
            "OFFICER_PREMATURE_CLOSURE_OVERRIDE"
            if req.confirm_premature_override
            else "OFFICER_STATUS_TRANSITION"
        ),
        reasoning=(
            f"Status updated {existing.get('status')} -> {normalized_status} by {current_user.email}{override_note}. "
            f"{clean_res or ''}".strip()
        ),
    )
    await invalidate_grievance_caches(include_metadata=False)
    return {"grievance": _serialize_grievance(updated, store)}


@router.post("/grievances/{grievance_id}/check-closure")
@limiter.limit(settings.rate_limit_default)
def check_grievance_closure(
    request: Request,
    grievance_id: str,
    req: CheckClosureRequest,
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): Evaluate if proposed corrective action is substantive or premature."""
    gid = validate_grievance_id(grievance_id)
    store = get_store(db)
    existing = store.get_grievance(gid)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Grievance '{gid}' not found.")
    enforce_department_scope(current_user, existing.get("department_id"))

    clean_proof = _validate_proof_photo_url(req.proof_photo_url)
    cat = store.get_category(existing.get("category_id", ""))
    cat_name = cat["category"] if cat else (existing.get("category_id") or "General Civic")

    return evaluate_premature_closure(
        complaint_text=existing.get("complaint_text") or existing.get("ai_summary") or "",
        category_name=cat_name,
        corrective_action_note=req.corrective_action_note,
        work_order_ref=req.work_order_ref,
        proof_photo_url=clean_proof,
    )


@router.post("/grievances/{grievance_id}/draft-reply")
@limiter.limit(settings.rate_limit_default)
def draft_officer_reply(
    request: Request,
    grievance_id: str,
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): Generate a multilingual RAG-grounded AI draft reply with mandatory disclaimer."""
    gid = validate_grievance_id(grievance_id)
    store = get_store(db)
    existing = store.get_grievance(gid)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Grievance '{gid}' not found.")
    enforce_department_scope(current_user, existing.get("department_id"))

    cat = store.get_category(existing.get("category_id", ""))
    dept = store.get_department(existing.get("department_id", ""))
    dept_name = dept["department_name"] if dept else (existing.get("department_id") or "District Department")
    cat_label = cat["category"] if cat else (existing.get("category_id") or "Civic Service")
    sub_label = cat.get("subcategory", "") if cat else ""
    taluka = existing.get("broad_location_taluka") or "Nanded"
    locality = (
        "your reported area"
        if existing.get("identity_hiding") or existing.get("sensitive")
        else (existing.get("broad_location_locality") or "your ward")
    )
    lang = str(existing.get("detected_language") or existing.get("original_language") or "en").lower()
    if lang not in {"mr", "hi", "en"}:
        lang = "en"

    query_vec = existing.get("embedding")
    if not isinstance(query_vec, list):
        query_vec = embed_text(existing.get("complaint_text") or existing.get("ai_summary") or cat_label)
    precedents = retrieve_similar_history(store, query_vec, top_k=3)
    precedent_ids = [p["grievance_id"] for p in precedents if p.get("grievance_id")]

    draft_reply = ""
    live_settings = get_settings()
    genai_client = None if live_settings.is_benchmark_mock else get_genai_client()
    if genai_client is not None:
        try:
            prec_context = "; ".join(
                f"{p['grievance_id']}: {p.get('resolution_text') or p.get('status')}"
                for p in precedents[:2]
            )
            prompt = (
                f"Draft a concise, polite official field corrective action response in language code '{lang}' "
                f"(mr=Marathi, hi=Hindi, en=English) for grievance {gid}.\n"
                f"Department: {dept_name}\nCategory: {cat_label} ({sub_label})\nLocation: {locality}, {taluka}\n"
                f"Precedents: {prec_context or 'Standard SOP'}\n"
                f"Complaint summary: {mask_pii(existing.get('ai_summary') or existing.get('complaint_text') or '')[:400]}\n"
                "Output plain text only (2-3 sentences), zero PII, no false promises."
            )
            resp = genai_client.models.generate_content(
                model=live_settings.gemini_model,
                contents=[prompt],
            )
            draft_reply = mask_pii(sanitize_untrusted_text(getattr(resp, "text", "") or "", max_length=480))
        except Exception:
            draft_reply = ""

    if not draft_reply:
        prec_hint = f" (SOP ref: {precedent_ids[0]})" if precedent_ids else ""
        if lang == "mr":
            draft_reply = (
                f"{dept_name} पथकामार्फत {locality}, {taluka} येथील {cat_label} ({sub_label}) तक्रारीची तपासणी करून आवश्यक दुरुस्ती काम पूर्ण करण्यात आले आहे{prec_hint}."
            )
        elif lang == "hi":
            draft_reply = (
                f"{dept_name} की टीम द्वारा {locality}, {taluka} में {cat_label} ({sub_label}) शिकायत का निरीक्षण कर आवश्यक सुधार कार्य पूरा किया गया है{prec_hint}."
            )
        else:
            draft_reply = (
                f"Field team from {dept_name} inspected {locality}, {taluka} for {cat_label} ({sub_label}) "
                f"and completed necessary corrective maintenance{prec_hint}."
            )

    return {
        "grievance_id": gid,
        "draft_reply": mask_pii(draft_reply),
        "language": lang,
        "ai_generated": True,
        "disclaimer": "AI-Generated Draft — Review & Edit Before Signing",
        "precedents_used": precedent_ids,
    }


@router.post("/grievances/{grievance_id}/verify-outcome")
@limiter.limit(settings.rate_limit_submit)
async def verify_grievance_outcome(
    request: Request,
    grievance_id: str,
    req: VerifyOutcomeRequest,
    db: Session = Depends(get_db),
):
    """Public Two-Key Citizen Outcome Verification ('Disposal != Resolution')."""
    gid = validate_grievance_id(grievance_id)
    store = get_store(db)
    existing = store.get_grievance(gid)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Grievance '{gid}' not found.")

    safe_feedback = mask_pii(sanitize_untrusted_text(req.feedback or "", max_length=1000))

    if req.verified:
        now_dt = utcnow()
        verified_val: Any = now_dt.isoformat() if store.using_supabase else now_dt
        updated = store.update_grievance(
            gid,
            {
                "citizen_verified": True,
                "status": "VERIFIED_RESOLVED",
                "citizen_feedback": safe_feedback or "Citizen confirmed substantive delivery of resolution.",
                "verified_at": verified_val,
                "sla_breach_risk": False,
            },
        )
        record_audit_entry(
            store=store,
            grievance_id=gid,
            actor="CITIZEN",
            model_or_agent="citizen_two_key_verification",
            confidence=None,
            tool_or_action="citizen_verify_outcome_closed",
            policy_rule_applied="TWO_KEY_SUBSTANTIVE_RESOLUTION_CONFIRMED",
            reasoning=(
                f"Citizen verified substantive closure of {gid} (status=VERIFIED_RESOLVED). "
                f"{safe_feedback}".strip()
            ),
        )
        await invalidate_grievance_caches(include_metadata=False)
        return {
            "verified": True,
            "grievance": _serialize_grievance(updated, store, public_view=True),
        }

    # Not fixed yet -> reopen and escalate through existing dispute workflow
    reopen_reason = (
        safe_feedback
        if len(safe_feedback) >= 5
        else "Citizen reported issue not fixed yet during two-key outcome verification."
    )
    updated = store.update_grievance(
        gid,
        {
            "citizen_verified": False,
            "status": "DISPUTED_REOPENED",
            "citizen_feedback": reopen_reason,
            "sla_breach_risk": True,
            "escalation_level": 2,
            "sla_alert_reason": f"L2 Nodal Escalation — Two-key verification rejected closure: {reopen_reason}",
            "policy_gate_reason": (
                f"Citizen reported outcome not delivered ({reopen_reason}); escalated to L2 Nodal Officer review."
            ),
        },
    )
    dept = store.get_department(existing.get("department_id", ""))
    esc_wo = dispatch_work_order(store, updated, dept, action_type="ESCALATION")
    record_audit_entry(
        store=store,
        grievance_id=gid,
        actor="CITIZEN",
        model_or_agent="citizen_two_key_verification",
        confidence=None,
        tool_or_action="citizen_verify_outcome_reopened_l2",
        policy_rule_applied="TWO_KEY_OUTCOME_NOT_DELIVERED_L2_ESCALATION",
        reasoning=(
            f"Citizen rejected closure on {gid}; reopened as DISPUTED_REOPENED (escalation_level=2) with "
            f"ESCALATION work-order {esc_wo['work_order_id']}. Reason: {reopen_reason}"
        ),
    )
    await invalidate_grievance_caches(include_metadata=False)
    return {
        "verified": False,
        "grievance": _serialize_grievance(updated, store, public_view=True),
        "escalation_work_order": esc_wo,
    }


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
            "escalation_level": 2,
            "sla_alert_reason": f"L2 Nodal Escalation — Citizen dispute reopened case: {safe_reason}",
            "policy_gate_reason": f"Citizen disputed outcome ({safe_reason}); escalated to L2 Nodal Officer review.",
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

    # Extension 07: Step up escalation ladder idempotently under the SAME GRV ID
    try:
        from app.ext7_escalations import escalate_on_dispute

        escalate_on_dispute(
            gid,
            dispute_id=esc_wo.get("work_order_id"),
            reason=safe_reason,
            created_at=str(existing.get("created_at") or existing.get("submission_date") or "") or None,
            initial_deadline=str(existing.get("sla_deadline") or "") or None,
            store=store,
        )
    except Exception:
        pass

    await invalidate_grievance_caches(include_metadata=False)

    return {
        "grievance": _serialize_grievance(updated, store, public_view=True),
        "escalation_work_order": esc_wo,
    }
