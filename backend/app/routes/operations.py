"""Operational routes: /api/incidents, /api/work-orders, /api/audit-logs, /api/traces, /api/analytics."""

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.agents.action_agent import dispatch_work_order, record_audit_entry
from app.database import get_db, get_store
from app.utils import get_broad_taluka_coords, mask_pii

router = APIRouter(prefix="/api", tags=["Operations"])


class WorkOrderCreateRequest(BaseModel):
    grievance_id: str
    action_type: str = "MANUAL_DISPATCH"
    officer_name: str = "District Nodal Officer"


class IncidentConfirmRequest(BaseModel):
    status: str = "CONFIRMED"
    officer_name: str = "District Nodal Officer"


@router.get("/incidents")
def list_incident_clusters(db: Session = Depends(get_db)):
    """List duplicate incident_clusters with linked individual grievances (zero silent drops)."""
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
def confirm_incident_cluster(
    incident_id: str, req: IncidentConfirmRequest, db: Session = Depends(get_db)
):
    """Officer confirmation of duplicate incident cluster while preserving individual IDs."""
    store = get_store(db)
    existing = store.get_incident(incident_id)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Incident '{incident_id}' not found.")

    new_status = req.status.strip().upper()
    updated = store.update_incident(incident_id, {"status": new_status})

    record_audit_entry(
        store=store,
        grievance_id=None,
        actor="HUMAN_OFFICER",
        model_or_agent=req.officer_name,
        confidence=None,
        tool_or_action="confirm_incident_cluster",
        policy_rule_applied="SAFETY_RULE_PRESERVE_INDIVIDUAL_GRIEVANCE_IDS",
        reasoning=(
            f"Officer updated incident cluster {incident_id} status to {new_status}; "
            f"all linked ticket IDs preserved individually."
        ),
    )
    return {"incident": updated}


@router.get("/work-orders")
def list_work_orders(
    grievance_id: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """View mock department work-orders & webhook payloads."""
    store = get_store(db)
    rows = store.list_work_orders(grievance_id=grievance_id)
    return {
        "count": len(rows),
        "note": "All work-orders and webhooks are simulated prototype actions.",
        "work_orders": rows,
    }


@router.post("/work-orders")
def create_work_order(req: WorkOrderCreateRequest, db: Session = Depends(get_db)):
    """Create a mock department work-order for an existing grievance."""
    store = get_store(db)
    grievance = store.get_grievance(req.grievance_id)
    if not grievance:
        raise HTTPException(status_code=404, detail=f"Grievance '{req.grievance_id}' not found.")

    dept = store.get_department(grievance.get("department_id", ""))
    wo = dispatch_work_order(store, grievance, dept, action_type=req.action_type)

    if grievance.get("status") in {"OPEN", "HUMAN_REVIEW"}:
        store.update_grievance(req.grievance_id, {"status": "IN_PROGRESS"})

    record_audit_entry(
        store=store,
        grievance_id=req.grievance_id,
        actor="HUMAN_OFFICER",
        model_or_agent=req.officer_name,
        confidence=None,
        tool_or_action="create_mock_work_order",
        policy_rule_applied="MOCK_DEPARTMENT_DISPATCH",
        reasoning=(
            f"Officer dispatched {req.action_type} work-order {wo['work_order_id']} "
            f"to {wo['mock_webhook_id']}."
        ),
    )
    return {"work_order": wo}


@router.get("/audit-logs")
def list_audit_logs(
    grievance_id: Optional[str] = Query(default=None),
    actor: Optional[str] = Query(default=None),
    limit: int = Query(default=150, ge=1, le=500),
    db: Session = Depends(get_db),
):
    """View chronological AI_SYSTEM, HUMAN_OFFICER, and CITIZEN audit records."""
    store = get_store(db)
    rows = store.list_audit_logs(grievance_id=grievance_id, actor=actor, limit=limit)
    return {"count": len(rows), "audit_logs": rows}


@router.get("/traces/{grievance_id}")
def get_grievance_trace(grievance_id: str, db: Session = Depends(get_db)):
    """Return structured 5-agent trace spans and Langfuse trace URL."""
    store = get_store(db)
    trace = store.get_local_trace(grievance_id)
    if not trace:
        g = store.get_grievance(grievance_id)
        if not g:
            raise HTTPException(status_code=404, detail=f"Trace for '{grievance_id}' not found.")
        return {
            "trace_id": "external",
            "grievance_id": grievance_id,
            "langfuse_trace_url": g.get("langfuse_trace_url"),
            "spans": [],
        }
    return trace


@router.get("/analytics")
def get_dashboard_analytics(db: Session = Depends(get_db)):
    """Return dashboard KPIs, SLA alerts, incident clusters, and broad GIS markers."""
    store = get_store(db)
    grievances = store.list_grievances()
    incidents = store.list_incidents()
    work_orders = store.list_work_orders()
    history_rows = store.list_history(limit=1000)

    sla_alerts = [
        {
            "grievance_id": g["grievance_id"],
            "category_id": g.get("category_id"),
            "taluka": g.get("broad_location_taluka"),
            "sla_days": g.get("sla_days"),
            "sla_breach_risk": True,
            "sla_alert_reason": g.get("sla_alert_reason"),
            "status": g.get("status"),
        }
        for g in grievances
        if g.get("sla_breach_risk")
    ]

    gis_markers = []
    for g in grievances:
        hide = bool(g.get("identity_hiding"))
        taluka = g.get("broad_location_taluka") or "Nanded"
        seed = taluka if hide else g["grievance_id"]
        lat, lng = get_broad_taluka_coords(taluka, seed_text=seed)
        gis_markers.append(
            {
                "grievance_id": g["grievance_id"],
                "lat": lat,
                "lng": lng,
                "taluka": taluka,
                "locality": "Protected (Identity Hidden)" if hide else g.get("broad_location_locality"),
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
        "sla_alerts": sla_alerts,
        "gis_markers": gis_markers,
        "note": "GIS coordinates represent broad Taluka centroids only; PII is never exposed.",
    }
