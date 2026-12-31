"""FastAPI routes for Extension 05 (Silent Citizens) and Extension 06 (Recurring Hotspots)."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db, get_store
from app.ext5_silence import check_silent_citizens, get_silence_state
from app.hotspot_analyzer import analyze_hotspots, approve_preventive_inspection
from app.security import AuthenticatedUser, get_optional_user, require_roles

router = APIRouter(tags=["Extensions 05 & 06"])


@router.post("/api/citizens/check-silence")
def api_check_silent_citizens(
    threshold_hours: float = Query(default=24.0, ge=1.0, le=720.0),
    db: Session = Depends(get_db),
):
    """Find open grievances awaiting citizen reply past threshold and send idempotent reminders.

    Hard invariant: NEVER auto-closes or marks a grievance resolved due to silence.
    """
    store = get_store(db)
    grvs = store.list_grievances()
    return check_silent_citizens(grvs, threshold_hours=threshold_hours, store=store)


@router.get("/api/citizens/silence-state")
def api_get_silence_state():
    """Return tracked reminders and urgent human attention flags."""
    return get_silence_state()


@router.get("/api/analytics/hotspots")
def api_get_hotspots(db: Session = Depends(get_db)):
    """Return separated Single-Incident Clusters vs Recurring Post-Repair Hotspots."""
    try:
        store = get_store(db)
        grvs = store.list_grievances()
    except Exception:
        grvs = []
    return analyze_hotspots(grvs, include_seeded=True)


@router.post("/api/hotspots/{hotspot_id}/approve-inspection")
def api_approve_inspection(
    hotspot_id: str,
    db: Session = Depends(get_db),
    current_user: Optional[AuthenticatedUser] = Depends(get_optional_user),
):
    """Approve a preventive inspection proposal for a recurring hotspot."""
    store = get_store(db)
    approver = current_user.email if current_user else "OFFICER"
    return approve_preventive_inspection(hotspot_id, approved_by=approver, store=store)
