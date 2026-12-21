"""Operational routes: RBAC-protected incidents, work-orders, immutable audit logs, traces, and public anonymized GIS."""

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.agents.action_agent import dispatch_work_order, record_audit_entry
from app.database import get_db, get_store
from app.security import (
    AuthenticatedUser,
    get_optional_user,
    limiter,
    require_roles,
    sanitize_untrusted_text,
    settings,
    validate_grievance_id,
)
from app.utils import get_broad_taluka_coords, mask_pii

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
    _current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): List duplicate incident_clusters with linked individual grievances."""
    store = get_store(db)
    clusters = store.list_incidents()
    grievances = store.list_grievances()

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
    ]
    return {"count": len(enriched), "incidents": enriched}


@router.patch("/incidents/{incident_id}/confirm")
@limiter.limit(settings.rate_limit_default)
def confirm_incident_cluster(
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
    return {"incident": updated}


@router.get("/work-orders")
@limiter.limit(settings.rate_limit_default)
def list_work_orders(
    request: Request,
    grievance_id: Optional[str] = Query(default=None, max_length=48),
    _current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): View mock department work-orders & webhook payloads."""
    store = get_store(db)
    gid = validate_grievance_id(grievance_id) if grievance_id else None
    rows = store.list_work_orders(grievance_id=gid)
    return {
        "count": len(rows),
        "note": "All work-orders and webhooks are simulated prototype actions.",
        "work_orders": rows,
    }


@router.post("/work-orders")
@limiter.limit(settings.rate_limit_default)
def create_work_order(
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
    return {"work_order": wo}


@router.get("/audit-logs")
@limiter.limit(settings.rate_limit_default)
def list_audit_logs(
    request: Request,
    grievance_id: Optional[str] = Query(default=None, max_length=48),
    actor: Optional[str] = Query(default=None, max_length=32),
    limit: int = Query(default=150, ge=1, le=500),
    _current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): View chronological append-only audit records."""
    store = get_store(db)
    gid = validate_grievance_id(grievance_id) if grievance_id else None
    rows = store.list_audit_logs(grievance_id=gid, actor=actor, limit=limit)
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
    _current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
    db: Session = Depends(get_db),
):
    """Protected (OFFICER/ADMIN): Return structured 5-agent trace spans and Langfuse trace URL."""
    gid = validate_grievance_id(grievance_id)
    store = get_store(db)
    trace = store.get_local_trace(gid)
    if not trace:
        g = store.get_grievance(gid)
        if not g:
            raise HTTPException(status_code=404, detail=f"Trace for '{gid}' not found.")
        return {
            "trace_id": "external",
            "grievance_id": gid,
            "langfuse_trace_url": g.get("langfuse_trace_url"),
            "spans": [],
        }
    return trace


@router.get("/analytics")
@limiter.limit(settings.rate_limit_default)
def get_dashboard_analytics(
    request: Request,
    optional_user: Optional[AuthenticatedUser] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """
    Return aggregate KPIs and broad Taluka centroid GIS markers (zero exact addresses or PII).
    Detailed SLA alert reasons are included only for authenticated Officer/Admin sessions.
    """
    store = get_store(db)
    grievances = store.list_grievances()
    incidents = store.list_incidents()
    work_orders = store.list_work_orders()
    history_rows = store.list_history(limit=1000)

    is_officer = optional_user is not None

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

    return {
        "kpis": {
            "total_live_grievances": len(grievances),
            "human_review_queue": sum(
                1 for g in grievances if g.get("status") in {"HUMAN_REVIEW", "DISPUTED_REOPENED"}
            ),
            "auto_resolved_count": sum(1 for g in grievances if g.get("status") == "AUTO_RESOLVED"),
            "sensitive_cases": sum(1 for g in grievances if g.get("sensitive")),
            "sla_alerts_count": len(sla_alerts),
            "incident_clusters_count": len(incidents),
            "multi_ticket_clusters": sum(1 for c in incidents if (c.get("ticket_count") or 0) > 1),
            "work_orders_count": len(work_orders),
            "historical_rag_records": len(history_rows),
        },
        "sla_alerts": sla_alerts if is_officer else [],
        "gis_markers": gis_markers,
        "note": "GIS coordinates represent broad Taluka centroids only; PII is never exposed.",
    }
