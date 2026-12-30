"""FastAPI routes for Extension 03 (Multi-Dept Task DAG & Loop Breaker)
and Extension 07 (Simulated Clock & Idempotent Escalation Ladder).
"""

from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.clock import advance_clock, get_clock_state, reset_clock
from app.database import get_db, get_store
from app.ext3_tasks import (
    TaskConflictError,
    TaskNotFoundError,
    create_task,
    decompose_grievance_tasks,
    get_incomplete_tasks,
    list_tasks,
    transfer_task,
    update_task_status,
)
from app.ext7_escalations import (
    ensure_case_initialized,
    escalate_on_dispute,
    get_case_timeline,
    record_resolution_event,
    run_sla_escalation_check,
)
from app.security import AuthenticatedUser, get_optional_user, require_roles

router = APIRouter(tags=["Extensions 03 & 07"])


# ── Pydantic Models ──────────────────────────────────────────────────────────

class ClockAdvanceRequest(BaseModel):
    hours: float = Field(default=0.0, ge=0.0, le=720.0)
    days: float = Field(default=0.0, ge=0.0, le=30.0)


class CreateTaskRequest(BaseModel):
    auto_decompose: bool = False
    text: Optional[str] = None
    title: Optional[str] = None
    department_id: Optional[str] = None
    owner_name: str = "Duty Officer"
    deadline: Optional[str] = None
    depends_on_task_ids: List[str] = Field(default_factory=list)


class UpdateTaskRequest(BaseModel):
    status: str
    progress_note: Optional[str] = None
    owner_name: Optional[str] = None


class TransferTaskRequest(BaseModel):
    to_dept: str = Field(..., min_length=2, max_length=64)
    reason: str = Field(default="Reassigned for department action", max_length=300)


class ReopenEscalateRequest(BaseModel):
    reason: str = Field(default="Citizen disputed resolution", min_length=3, max_length=500)
    dispute_id: Optional[str] = None


# ── Extension 07: Simulated Clock ───────────────────────────────────────────

@router.get("/api/clock")
def api_get_clock():
    """Return current simulated clock state (public-safe read)."""
    return get_clock_state()


@router.post("/api/clock/advance")
def api_advance_clock(
    req: ClockAdvanceRequest,
    db: Session = Depends(get_db),
):
    """Advance the simulated clock and automatically run idempotent SLA checks."""
    if req.hours <= 0 and req.days <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide hours > 0 or days > 0 to advance the simulated clock.",
        )
    clock = advance_clock(hours=req.hours, days=req.days)
    store = get_store(db)
    escalation_result = run_sla_escalation_check(store=store)
    return {
        "clock": clock,
        "escalation_check": escalation_result,
    }


@router.post("/api/clock/reset")
def api_reset_clock():
    """Reset the simulated clock back to real wall-clock UTC time."""
    return {"clock": reset_clock()}


# ── Extension 07: Idempotent Escalation Ladder & Timeline ───────────────────

@router.post("/api/escalations/check")
def api_run_escalations_check(db: Session = Depends(get_db)):
    """Run an idempotent SLA deadline check against the simulated clock."""
    store = get_store(db)
    return {
        "clock": get_clock_state(),
        **run_sla_escalation_check(store=store),
    }


@router.get("/api/grievances/{ticket_id}/timeline")
def api_get_grievance_timeline(ticket_id: str, db: Session = Depends(get_db)):
    """Return the unified escalation timeline and preserved original filing age."""
    store = get_store(db)
    grv = store.get_grievance(ticket_id)
    if grv and not get_case_timeline(ticket_id).get("timeline"):
        ensure_case_initialized(
            ticket_id,
            created_at=str(grv.get("created_at") or grv.get("submission_date") or ""),
            initial_deadline=str(grv.get("sla_deadline") or "") or None,
            status=str(grv.get("status") or "OPEN"),
        )
    return get_case_timeline(ticket_id)


@router.post("/api/grievances/{ticket_id}/reopen-escalate")
def api_reopen_escalate(
    ticket_id: str,
    req: ReopenEscalateRequest,
    db: Session = Depends(get_db),
):
    """Reopen the SAME grievance ID on citizen dispute and escalate strictly ONE level."""
    store = get_store(db)
    grv = store.get_grievance(ticket_id)
    created_at = str(grv.get("created_at") or grv.get("submission_date") or "") if grv else None
    initial_deadline = str(grv.get("sla_deadline") or "") if grv else None

    case_state, escalated = escalate_on_dispute(
        ticket_id,
        dispute_id=req.dispute_id,
        reason=req.reason,
        created_at=created_at or None,
        initial_deadline=initial_deadline or None,
        store=store,
    )
    return {
        "grievance_id": ticket_id,
        "escalated": escalated,
        "case": case_state,
    }


# ── Extension 03: Linked Tasks DAG & Hand-Off Loop Detector ─────────────────

@router.get("/api/grievances/{ticket_id}/tasks")
def api_list_grievance_tasks(ticket_id: str):
    """Return all linked multi-department tasks and closure readiness for a grievance."""
    tasks = list_tasks(ticket_id)
    incomplete = [t for t in tasks if t["status"] != "COMPLETED"]
    return {
        "grievance_id": ticket_id,
        "tasks": tasks,
        "total": len(tasks),
        "incomplete_count": len(incomplete),
        "can_close_parent": len(incomplete) == 0,
    }


@router.post("/api/grievances/{ticket_id}/tasks")
def api_create_or_decompose_tasks(
    ticket_id: str,
    req: CreateTaskRequest,
    db: Session = Depends(get_db),
    current_user: Optional[AuthenticatedUser] = Depends(get_optional_user),
):
    """Create a linked task or automatically decompose a multi-department grievance."""
    store = get_store(db)
    if req.auto_decompose:
        source_text = req.text or ""
        if not source_text:
            grv = store.get_grievance(ticket_id)
            source_text = str((grv or {}).get("raw_text") or (grv or {}).get("summary") or "")
        tasks, created_new = decompose_grievance_tasks(
            ticket_id,
            source_text,
            store=store,
        )
        return {
            "grievance_id": ticket_id,
            "auto_decomposed": created_new,
            "tasks": tasks,
        }

    if not req.title or not req.department_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Both 'title' and 'department_id' are required when auto_decompose is false.",
        )
    try:
        task = create_task(
            grievance_id=ticket_id,
            title=req.title,
            department_id=req.department_id,
            owner_name=req.owner_name,
            deadline=req.deadline,
            depends_on_task_ids=req.depends_on_task_ids,
            store=store,
        )
    except TaskNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return {"grievance_id": ticket_id, "task": task}


@router.patch("/api/tasks/{task_id}")
def api_update_task(
    task_id: str,
    req: UpdateTaskRequest,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
):
    """Update task status/progress while enforcing strict upstream dependencies."""
    store = get_store(db)
    actor = "ADMIN" if current_user.role == "ADMIN" else "HUMAN_OFFICER"
    try:
        updated = update_task_status(
            task_id,
            req.status,
            progress_note=req.progress_note,
            owner_name=req.owner_name,
            actor=actor,
            store=store,
        )
    except TaskNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except TaskConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"task": updated}


@router.post("/api/tasks/{task_id}/transfer")
def api_transfer_task(
    task_id: str,
    req: TransferTaskRequest,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(require_roles("OFFICER", "ADMIN")),
):
    """Transfer a task between departments with automatic A -> B -> A loop breaker."""
    store = get_store(db)
    actor = "ADMIN" if current_user.role == "ADMIN" else "HUMAN_OFFICER"
    try:
        updated = transfer_task(
            task_id,
            req.to_dept,
            req.reason,
            actor=actor,
            store=store,
        )
    except TaskNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except TaskConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"task": updated, "loop_detected": updated.get("loop_detected", False)}


@router.post("/api/grievances/{ticket_id}/closure-check-dag")
def api_closure_check_dag(ticket_id: str):
    """Verify whether all linked DAG tasks are COMPLETED before closing the parent grievance."""
    incomplete = get_incomplete_tasks(ticket_id)
    if incomplete:
        names = [f"{t['task_id']} ({t['title']} - {t['status']})" for t in incomplete]
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot close grievance: incomplete linked task(s) remain: " + ", ".join(names),
        )
    return {"grievance_id": ticket_id, "can_close": True, "incomplete_count": 0}
