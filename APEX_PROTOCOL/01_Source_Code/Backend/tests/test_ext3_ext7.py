"""Offline verification tests for HackFusion 4.0 Extension 03 & Extension 07."""

from __future__ import annotations

import pytest

from app.clock import advance_clock, get_clock_state, now_iso, reset_clock
from app.ext3_tasks import (
    SENIOR_ESCALATION_OFFICER,
    TaskConflictError,
    decompose_grievance_tasks,
    get_incomplete_tasks,
    list_tasks,
    reset_ext3_store,
    transfer_task,
    update_task_status,
)
from app.ext7_escalations import (
    ensure_case_initialized,
    escalate_on_dispute,
    get_case_timeline,
    reset_ext7_store,
    run_sla_escalation_check,
)


@pytest.fixture(autouse=True)
def _clean_stores():
    reset_clock()
    reset_ext3_store(persist=False)
    reset_ext7_store(persist=False)
    yield
    reset_clock()
    reset_ext3_store(persist=False)
    reset_ext7_store(persist=False)


def test_ext3_multi_dept_dag_unlock_and_closure_guard():
    gid = "GRV-EXT3-DAG-001"
    tasks, created = decompose_grievance_tasks(
        gid,
        "burst water pipe damaged road and streetlight in Wazirabad",
    )
    assert created is True
    assert len(tasks) == 3

    by_dept = {t["department_id"]: t for t in tasks}
    water = by_dept["DEPT_WATER"]
    elec = by_dept["DEPT_ELEC"]
    road = by_dept["DEPT_ROADS"]

    assert water["status"] == "READY"
    assert elec["status"] == "READY"
    assert road["status"] == "BLOCKED"
    assert water["task_id"] in road["depends_on_task_ids"]

    # Attempting to start/complete blocked Road task must raise 409 conflict
    with pytest.raises(TaskConflictError):
        update_task_status(road["task_id"], "IN_PROGRESS")
    with pytest.raises(TaskConflictError):
        update_task_status(road["task_id"], "COMPLETED")

    # Parent cannot close while tasks remain incomplete
    assert len(get_incomplete_tasks(gid)) == 3

    # Completing Water automatically unlocks Road -> READY
    update_task_status(water["task_id"], "COMPLETED")
    after_water = {t["department_id"]: t for t in list_tasks(gid)}
    assert after_water["DEPT_ROADS"]["status"] == "READY"

    # Parent still cannot close while Elec and Road are incomplete
    assert len(get_incomplete_tasks(gid)) == 2

    # Completing remaining tasks allows parent closure
    update_task_status(elec["task_id"], "COMPLETED")
    update_task_status(road["task_id"], "COMPLETED")
    assert len(get_incomplete_tasks(gid)) == 0

    # Re-decompose is strictly idempotent
    tasks_again, created_again = decompose_grievance_tasks(
        gid,
        "burst water pipe damaged road and streetlight",
    )
    assert created_again is False
    assert len(tasks_again) == 3


def test_ext3_handoff_loop_detector_stops_and_freezes():
    gid = "GRV-EXT3-LOOP-001"
    tasks, _ = decompose_grievance_tasks(
        gid,
        "burst water pipe damaged road and streetlight",
    )
    water = next(t for t in tasks if t["department_id"] == "DEPT_WATER")

    # Transfer A -> B (first hand-off allowed)
    t1 = transfer_task(water["task_id"], "DEPT_ROADS", reason="Needs excavation")
    assert t1["loop_detected"] is False
    assert t1["department_id"] == "DEPT_ROADS"
    assert t1["status"] != "LOOP_ESCALATED"

    # Bounce unchanged B -> A (same progress_version -> loop detected!)
    t2 = transfer_task(water["task_id"], "DEPT_WATER", reason="Bounce back unchanged")
    assert t2["loop_detected"] is True
    assert t2["status"] == "LOOP_ESCALATED"
    assert t2["responsible_senior_officer"] == SENIOR_ESCALATION_OFFICER
    assert len(t2["transfer_history"]) == 2

    # Further transfers are frozen (409 conflict)
    with pytest.raises(TaskConflictError):
        transfer_task(water["task_id"], "DEPT_ELEC", reason="Trying to bounce again")


def test_ext7_simulated_clock_dispute_and_idempotent_escalation_ladder():
    gid = "GRV-EXT7-LADDER-001"
    original_ts = now_iso()
    initial = ensure_case_initialized(gid, created_at=original_ts, status="RESOLVED")
    assert initial["escalation_level"] == 0
    assert initial["current_owner_role"] == "Duty Officer"

    # Citizen dispute reopens SAME GRV ID and steps L0 -> L1 (Supervisor)
    c1, esc1 = escalate_on_dispute(
        gid,
        dispute_id="DSP-100",
        reason="Issue still leaking after closure",
    )
    assert esc1 is True
    assert c1["grievance_id"] == gid
    assert c1["escalation_level"] == 1
    assert c1["current_owner_role"] == "Supervisor"
    assert c1["original_created_at"] == original_ts

    # Repeating SAME dispute trigger is strictly idempotent
    c1_dup, esc1_dup = escalate_on_dispute(
        gid,
        dispute_id="DSP-100",
        reason="Duplicate submit",
    )
    assert esc1_dup is False
    assert c1_dup["escalation_level"] == 1

    # Advance simulated clock past Supervisor's 24h SLA -> L1 -> L2 (Senior Officer)
    advance_clock(hours=25)
    assert get_clock_state()["is_simulated"] is True
    check1 = run_sla_escalation_check()
    assert gid in check1["escalated_grievance_ids"]

    c2 = get_case_timeline(gid)
    assert c2["escalation_level"] == 2
    assert c2["current_owner_role"] == "Senior Officer"
    assert c2["original_created_at"] == original_ts  # never mutated!

    # Running SLA check again immediately is strictly idempotent (no double-escalation)
    check1_dup = run_sla_escalation_check()
    assert check1_dup["escalated_count"] == 0
    assert get_case_timeline(gid)["escalation_level"] == 2

    # Advance simulated clock past Senior Officer's 24h SLA -> L3 HUMAN_INTERVENTION_REQUIRED
    advance_clock(hours=25)
    check2 = run_sla_escalation_check()
    assert gid in check2["escalated_grievance_ids"]

    c3 = get_case_timeline(gid)
    assert c3["escalation_level"] == 3
    assert c3["human_intervention_required"] is True
    assert c3["current_owner_role"] == "HUMAN_INTERVENTION_REQUIRED"
    assert c3["age_hours"] >= 49.0
    assert len(c3["timeline"]) == 4  # FILED -> DISPUTE -> SLA L2 -> SLA L3
