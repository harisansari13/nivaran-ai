"""Operational routes: RBAC-protected incidents, work-orders, immutable audit logs, traces, and public anonymized GIS."""

import asyncio
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.agents.action_agent import dispatch_work_order, record_audit_entry, verify_audit_ledger
from app.cache import (
    CACHE_KEY_ANALYTICS_OFFICER,
    CACHE_KEY_ANALYTICS_PUBLIC,
    CACHE_KEY_GIS_PUBLIC,
    cache_get_json,
    cache_set_json,
    invalidate_grievance_caches,
)
from app.database import get_db, get_store, utcnow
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
)
from app.utils import get_broad_taluka_coords, mask_pii
from app.worker import worker_runtime

router = APIRouter(prefix="/api", tags=["Operations"])


class WorkOrderCreateRequest(BaseModel):
    grievance_id: str = Field(..., min_length=4, max_length=48)
    action_type: str = Field(default="MANUAL_DISPATCH", max_length=48)
    officer_name: Optional[str] = Field(default=None, max_length=120)


class IncidentConfirmRequest(BaseModel):
    status: str = Field(default="CONFIRMED", max_length=32)
    officer_name: Optional[str] = Field(default=None, max_length=120)


@router.get("/incidents")
@limiter.limit(settings.rate_limit_default)
def list_incident_clusters(
    request: Request,
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): List duplicate incident_clusters scoped to user department."""
    store = get_store(db)
    clusters = store.list_incidents()
    grievances = filter_grievances_for_user(current_user, store.list_grievances())

    by_incident: Dict[str, List[Dict[str, Any]]] = {}
    for g in grievances:
        iid = g.get("incident_id")
        if iid:
            by_incident.setdefault(iid, []).append(
                {
                    "grievance_id": g["grievance_id"],
                    "ai_summary": mask_pii(g.get("ai_summary") or ""),
                    "broad_location_taluka": g.get("broad_location_taluka"),
                    "broad_location_locality": (
                        "Protected Locality"
                        if g.get("identity_hiding")
                        else g.get("broad_location_locality")
                    ),
                    "status": g.get("status"),
                    "sla_breach_risk": bool(g.get("sla_breach_risk")),
                    "sensitive": bool(g.get("sensitive")),
                }
            )

    enriched = [
        {
            **c,
            "linked_grievances": by_incident.get(c["incident_id"], []),
        }
        for c in clusters
        if (current_user.role == "ADMIN" or not current_user.department_id or by_incident.get(c["incident_id"]))
    ]
    return {"count": len(enriched), "incidents": enriched}


@router.patch("/incidents/{incident_id}/confirm")
@limiter.limit(settings.rate_limit_default)
async def confirm_incident_cluster(
    request: Request,
    incident_id: str,
    req: IncidentConfirmRequest,
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): Confirm incident cluster while preserving individual IDs."""
    iid = validate_grievance_id(incident_id)
    store = get_store(db)
    existing = store.get_incident(iid)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Incident '{iid}' not found.")
    if current_user.role.upper() != "ADMIN" and current_user.department_id:
        linked = [
            g for g in store.list_grievances()
            if g.get("incident_id") == iid
        ]
        has_dept_ticket = any(
            (g.get("department_id") or "").strip() == current_user.department_id
            for g in linked
        )
        if not has_dept_ticket:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Department RBAC: Incident '{iid}' is outside your scoped department '{current_user.department_id}'.",
            )

    new_status = sanitize_untrusted_text(req.status, max_length=32).upper()
    updated = store.update_incident(iid, {"status": new_status})

    actor_type = "ADMIN" if current_user.role == "ADMIN" else "HUMAN_OFFICER"
    record_audit_entry(
        store=store,
        grievance_id=None,
        actor=actor_type,
        model_or_agent=f"{current_user.name} <{current_user.email}>",
        confidence=None,
        tool_or_action="confirm_incident_cluster",
        policy_rule_applied="SAFETY_RULE_PRESERVE_INDIVIDUAL_GRIEVANCE_IDS",
        reasoning=(
            f"Officer updated incident cluster {iid} status to {new_status}; "
            f"all linked ticket IDs preserved individually."
        ),
    )
    await invalidate_grievance_caches(include_metadata=False)
    return {"incident": updated}


@router.get("/work-orders")
@limiter.limit(settings.rate_limit_default)
def list_work_orders(
    request: Request,
    grievance_id: Optional[str] = Query(default=None, max_length=48),
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): View mock department work-orders scoped to user department."""
    store = get_store(db)
    gid = validate_grievance_id(grievance_id) if grievance_id else None
    rows = store.list_work_orders(grievance_id=gid)
    if current_user.role != "ADMIN" and current_user.department_id:
        rows = [w for w in rows if (w.get("department_id") or "").strip() == current_user.department_id]
    return {
        "count": len(rows),
        "note": "All work-orders and webhooks are simulated prototype actions.",
        "work_orders": rows,
    }


@router.post("/work-orders")
@limiter.limit(settings.rate_limit_default)
async def create_work_order(
    request: Request,
    req: WorkOrderCreateRequest,
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): Create a mock department work-order for an existing grievance."""
    gid = validate_grievance_id(req.grievance_id)
    store = get_store(db)
    grievance = store.get_grievance(gid)
    if not grievance:
        raise HTTPException(status_code=404, detail=f"Grievance '{gid}' not found.")
    enforce_department_scope(current_user, grievance.get("department_id"))

    action_type = sanitize_untrusted_text(req.action_type, max_length=48).upper() or "MANUAL_DISPATCH"
    dept = store.get_department(grievance.get("department_id", ""))
    wo = dispatch_work_order(store, grievance, dept, action_type=action_type)

    if grievance.get("status") in {"OPEN", "HUMAN_REVIEW"}:
        store.update_grievance(gid, {"status": "IN_PROGRESS"})

    actor_type = "ADMIN" if current_user.role == "ADMIN" else "HUMAN_OFFICER"
    record_audit_entry(
        store=store,
        grievance_id=gid,
        actor=actor_type,
        model_or_agent=f"{current_user.name} <{current_user.email}>",
        confidence=None,
        tool_or_action="create_mock_work_order",
        policy_rule_applied="MOCK_DEPARTMENT_DISPATCH",
        reasoning=(
            f"Officer dispatched {action_type} work-order {wo['work_order_id']} "
            f"to {wo['mock_webhook_id']}."
        ),
    )
    await invalidate_grievance_caches(include_metadata=False)
    return {"work_order": wo}


@router.get("/audit-logs")
@limiter.limit(settings.rate_limit_default)
def list_audit_logs(
    request: Request,
    grievance_id: Optional[str] = Query(default=None, max_length=48),
    actor: Optional[str] = Query(default=None, max_length=32),
    limit: int = Query(default=150, ge=1, le=500),
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): View chronological append-only audit records (dept-scoped for OFFICER)."""
    store = get_store(db)
    gid = validate_grievance_id(grievance_id) if grievance_id else None
    if gid and current_user.role != "ADMIN" and current_user.department_id:
        target_g = store.get_grievance(gid)
        if target_g:
            enforce_department_scope(current_user, target_g.get("department_id"))
    rows = store.list_audit_logs(grievance_id=gid, actor=actor, limit=limit)
    if current_user.role != "ADMIN" and current_user.department_id:
        allowed_gids = {
            g["grievance_id"]
            for g in filter_grievances_for_user(current_user, store.list_grievances())
        }
        rows = [
            r for r in rows
            if r.get("grievance_id") in allowed_gids
        ]
    enriched = [
        {
            **r,
            "actor_type": r.get("actor"),
            "actor_id": r.get("model_or_agent"),
            "affected_id": r.get("grievance_id"),
            "action": r.get("tool_or_action"),
            "policy_rule": r.get("policy_rule_applied"),
            "timestamp": r.get("created_at"),
        }
        for r in rows
    ]
    return {"count": len(enriched), "audit_logs": enriched}


@router.get("/audit/verify")
@limiter.limit(settings.rate_limit_default)
def verify_audit_chain_endpoint(
    request: Request,
    _optional_user: Optional[AuthenticatedUser] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Read-only SHA-256 hash-chain audit verifier returning tamper-evidence report (zero PII)."""
    store = get_store(db)
    return verify_audit_ledger(store)


@router.delete("/audit-logs")
@router.put("/audit-logs")
@router.patch("/audit-logs")
@router.delete("/audit-logs/{log_id}")
@router.put("/audit-logs/{log_id}")
@router.patch("/audit-logs/{log_id}")
def block_audit_log_mutation(
    _current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
):
    """Enforce strict append-only immutability on audit_logs."""
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Audit logs are append-only and cannot be modified or deleted.",
    )


@router.get("/traces/{grievance_id}")
@limiter.limit(settings.rate_limit_default)
def get_grievance_trace(
    request: Request,
    grievance_id: str,
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): Return structured 5-agent trace spans and Langfuse trace URL."""
    gid = validate_grievance_id(grievance_id)
    store = get_store(db)
    g = store.get_grievance(gid)
    if g is not None:
        enforce_department_scope(current_user, g.get("department_id"))
    trace = store.get_local_trace(gid)
    if not trace:
        if not g:
            raise HTTPException(status_code=404, detail=f"Trace for '{gid}' not found.")
        return {
            "trace_id": "external",
            "grievance_id": gid,
            "langfuse_trace_url": g.get("langfuse_trace_url"),
            "spans": [],
        }
    return trace


@router.get("/dead-letter-jobs")
@limiter.limit(settings.rate_limit_default)
def list_dead_letter_jobs(
    request: Request,
    status_filter: Optional[str] = Query(default=None, alias="status", max_length=32),
    _current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): Inspect jobs moved to DEAD_LETTER after max retries."""
    store = get_store(db)
    jobs = store.list_dead_letter_jobs(status=status_filter)
    return {"count": len(jobs), "dead_letter_jobs": jobs}


@router.post("/dead-letter-jobs/{dlq_id}/replay")
@limiter.limit(settings.rate_limit_default)
async def replay_dead_letter_job(
    request: Request,
    dlq_id: str,
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): Re-enqueue a dead-letter grievance job for processing."""
    clean_id = validate_grievance_id(dlq_id)
    store = get_store(db)
    dlq_row = store.get_dead_letter_job(clean_id)
    if not dlq_row:
        raise HTTPException(status_code=404, detail=f"Dead-letter job '{clean_id}' not found.")

    gid = dlq_row["grievance_id"]
    store.update_grievance(gid, {"status": "QUEUED", "policy_gate_reason": "Replayed from DLQ by officer."})
    store.update_dead_letter_job(
        clean_id,
        {"status": "REPLAYED", "replayed_at": utcnow().isoformat() if store.using_supabase else utcnow()},
    )
    await worker_runtime.enqueue({"grievance_id": gid, "payload": dlq_row.get("payload") or {}, "attempt": 0})
    record_audit_entry(
        store=store,
        grievance_id=gid,
        actor="ADMIN" if current_user.role == "ADMIN" else "HUMAN_OFFICER",
        model_or_agent=f"{current_user.name} <{current_user.email}>",
        confidence=None,
        tool_or_action="replay_dead_letter_job",
        policy_rule_applied="ZERO_SILENT_DROP_DLQ_REPLAY",
        reasoning=f"Replayed dead-letter job {clean_id} for {gid}.",
    )
    await invalidate_grievance_caches(include_metadata=False)
    return {"status": "QUEUED", "dlq_id": clean_id, "grievance_id": gid}


@router.get("/gis/centroids")
@limiter.limit(settings.rate_limit_default)
async def get_public_gis_centroids(
    request: Request,
    db: Session = Depends(get_db),
):
    """Public anonymized broad-Taluka centroid aggregates (cached 30s)."""
    cached = await cache_get_json(CACHE_KEY_GIS_PUBLIC)
    if cached is not None:
        return cached

    store = get_store(db)
    grievances = await asyncio.to_thread(store.list_grievances)
    by_taluka: Dict[str, Dict[str, Any]] = {}
    for g in grievances:
        taluka = g.get("broad_location_taluka") or "Nanded"
        lat, lng = get_broad_taluka_coords(taluka, seed_text="")
        bucket = by_taluka.setdefault(
            taluka,
            {
                "taluka": taluka,
                "lat": lat,
                "lng": lng,
                "total": 0,
                "sla_risk": 0,
                "sensitive": 0,
            },
        )
        bucket["total"] += 1
        if g.get("sla_breach_risk"):
            bucket["sla_risk"] += 1
        if g.get("sensitive") or g.get("identity_hiding"):
            bucket["sensitive"] += 1

    payload = {
        "count": len(by_taluka),
        "centroids": list(by_taluka.values()),
        "note": "Broad Taluka centroids only; PII is never exposed.",
    }
    await cache_set_json(CACHE_KEY_GIS_PUBLIC, payload, ttl_seconds=settings.redis_cache_ttl_gis)
    return payload


def _normalize_lang_bucket(g: Dict[str, Any]) -> str:
    raw = str(g.get("detected_language") or g.get("original_language") or "").strip().lower()
    if raw in {"mr", "marathi"}:
        return "MR"
    if raw in {"hi", "hindi", "hinglish"}:
        return "HI"
    if raw in {"en", "english"}:
        return "EN"
    return "OTHER"


def _compute_governance_telemetry(grievances: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Compute language-wise AI agreement vs human override rates and two-key disposal vs verified rates."""
    buckets: Dict[str, Dict[str, Any]] = {
        lang: {"total": 0, "overridden": 0, "conf_sum": 0.0}
        for lang in ("MR", "HI", "EN", "OTHER")
    }
    disposed_statuses = {"RESOLVED", "PROPOSED_RESOLUTION", "AUTO_RESOLVED", "VERIFIED_RESOLVED", "CLOSED"}
    total_grievances = len(grievances)
    admin_disposed = 0
    citizen_verified = 0
    disputed_reopened = 0

    for g in grievances:
        lang_key = _normalize_lang_bucket(g)
        b = buckets[lang_key]
        b["total"] += 1
        if bool(g.get("human_overridden")):
            b["overridden"] += 1
        b["conf_sum"] += float(g.get("ai_confidence") or 0.0)

        st = str(g.get("status") or "").upper()
        if st in disposed_statuses:
            admin_disposed += 1
        if bool(g.get("citizen_verified")) or st == "VERIFIED_RESOLVED":
            citizen_verified += 1
        if st == "DISPUTED_REOPENED":
            disputed_reopened += 1

    language_accuracy: Dict[str, Dict[str, Any]] = {}
    for lang, b in buckets.items():
        tot = b["total"]
        ov = b["overridden"]
        agree = max(0, tot - ov)
        language_accuracy[lang] = {
            "total_cases": tot,
            "ai_agreement_count": agree,
            "human_override_count": ov,
            "ai_agreement_rate_pct": round((agree / tot) * 100.0, 1) if tot > 0 else 0.0,
            "human_override_rate_pct": round((ov / tot) * 100.0, 1) if tot > 0 else 0.0,
            "avg_confidence": round(b["conf_sum"] / tot, 3) if tot > 0 else 0.0,
        }

    return {
        "language_accuracy": language_accuracy,
        "outcome_metrics": {
            "total_grievances": total_grievances,
            "administrative_disposal_count": admin_disposed,
            "administrative_disposal_rate_pct": (
                round((admin_disposed / total_grievances) * 100.0, 1)
                if total_grievances > 0
                else 0.0
            ),
            "citizen_verified_count": citizen_verified,
            "citizen_verified_rate_pct": (
                round((citizen_verified / admin_disposed) * 100.0, 1)
                if admin_disposed > 0
                else 0.0
            ),
            "citizen_verified_of_total_pct": (
                round((citizen_verified / total_grievances) * 100.0, 1)
                if total_grievances > 0
                else 0.0
            ),
            "disputed_reopened_count": disputed_reopened,
        },
    }


@router.get("/analytics/governance")
@limiter.limit(settings.rate_limit_default)
def get_governance_analytics(
    request: Request,
    optional_user: Optional[AuthenticatedUser] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Anonymized AI-vs-human override telemetry and disposal-vs-verified outcome metrics."""
    store = get_store(db)
    grievances = store.list_grievances()
    if optional_user is not None:
        grievances = filter_grievances_for_user(optional_user, grievances)
    return _compute_governance_telemetry(grievances)


@router.get("/analytics")
@limiter.limit(settings.rate_limit_default)
async def get_dashboard_analytics(
    request: Request,
    optional_user: Optional[AuthenticatedUser] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """
    Return aggregate KPIs and broad Taluka centroid GIS markers (zero exact addresses or PII).
    Detailed SLA alert reasons and cross-department data follow strict officer/department scoping.
    Cached via Redis (fail-open to local TTL cache) with short TTLs.
    """
    is_officer = optional_user is not None
    scope_suffix = (
        f":{optional_user.department_id}"
        if (is_officer and optional_user.role.upper() != "ADMIN" and optional_user.department_id)
        else ""
    )
    cache_key = (
        f"{CACHE_KEY_ANALYTICS_OFFICER}{scope_suffix}"
        if is_officer
        else CACHE_KEY_ANALYTICS_PUBLIC
    )
    cached = await cache_get_json(cache_key)
    if cached is not None:
        return cached

    store = get_store(db)
    # A SQLAlchemy Session is intentionally request-scoped and is not safe for
    # concurrent use.  Keep each blocking query off the event loop, but run
    # them serially on this session instead of sharing it across four threads.
    grievances = await asyncio.to_thread(store.list_grievances)
    incidents = await asyncio.to_thread(store.list_incidents)
    work_orders = await asyncio.to_thread(store.list_work_orders)
    history_rows = await asyncio.to_thread(store.list_history, limit=1000)
    if is_officer:
        grievances = filter_grievances_for_user(optional_user, grievances)
        if optional_user.role.upper() != "ADMIN" and optional_user.department_id:
            dept_scope = optional_user.department_id
            dept_incident_ids = {g.get("incident_id") for g in grievances if g.get("incident_id")}
            incidents = [c for c in incidents if c.get("incident_id") in dept_incident_ids]
            work_orders = [w for w in work_orders if (w.get("department_id") or "").strip() == dept_scope]
    sla_alerts = [
        {
            "grievance_id": g["grievance_id"],
            "category_id": g.get("category_id"),
            "taluka": g.get("broad_location_taluka"),
            "sla_days": g.get("sla_days"),
            "sla_breach_risk": True,
            "sla_alert_reason": (
                mask_pii(g.get("sla_alert_reason") or "")
                if is_officer
                else "SLA breach threshold exceeded (sign in for officer details)."
            ),
            "status": g.get("status"),
        }
        for g in grievances
        if g.get("sla_breach_risk")
    ]

    gis_markers = []
    for g in grievances:
        hide = bool(g.get("identity_hiding")) or bool(g.get("sensitive")) or not is_officer
        taluka = g.get("broad_location_taluka") or "Nanded"
        # Broad Taluka centroid only — zero jitter/street-level coords on public/sensitive views
        lat, lng = get_broad_taluka_coords(taluka, seed_text="" if hide else g["grievance_id"])
        gis_markers.append(
            {
                "grievance_id": g["grievance_id"],
                "lat": lat,
                "lng": lng,
                "taluka": taluka,
                "locality": (
                    "Protected Locality (Identity Hidden)"
                    if (g.get("identity_hiding") or g.get("sensitive"))
                    else ("Broad Taluka Area" if not is_officer else g.get("broad_location_locality"))
                ),
                "category_id": g.get("category_id"),
                "status": g.get("status"),
                "sla_breach_risk": bool(g.get("sla_breach_risk")),
                "sensitive": bool(g.get("sensitive")),
                "incident_id": g.get("incident_id"),
            }
        )

    governance = _compute_governance_telemetry(grievances)

    payload = {
        "kpis": {
            "total_live_grievances": len(grievances),
            "human_review_queue": sum(
                1 for g in grievances if g.get("status") in {"HUMAN_REVIEW", "DISPUTED_REOPENED"}
            ),
            "auto_resolved_count": sum(
                1
                for g in grievances
                if g.get("status") in {"PROPOSED_RESOLUTION", "AUTO_RESOLVED", "VERIFIED_RESOLVED"}
            ),
            "proposed_resolution_count": sum(
                1
                for g in grievances
                if g.get("status") in {"PROPOSED_RESOLUTION", "AUTO_RESOLVED"}
            ),
            "sensitive_cases": sum(1 for g in grievances if g.get("sensitive")),
            "sla_alerts_count": len(sla_alerts),
            "incident_clusters_count": len(incidents),
            "multi_ticket_clusters": sum(1 for c in incidents if (c.get("ticket_count") or 0) > 1),
            "work_orders_count": len(work_orders),
            "historical_rag_records": len(history_rows),
        },
        "governance": governance,
        "sla_alerts": sla_alerts if is_officer else [],
        "gis_markers": gis_markers,
        "note": "GIS coordinates represent broad Taluka centroids only; PII is never exposed.",
    }
    await cache_set_json(cache_key, payload, ttl_seconds=settings.redis_cache_ttl_kpis)
    return payload
