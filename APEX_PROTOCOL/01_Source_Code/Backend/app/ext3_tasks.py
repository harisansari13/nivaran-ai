"""Extension 03: Multi-Department Linked Tasks DAG & Hand-Off Loop Detector.

Features:
- Linked tasks (`grievance_tasks`) attached to a single `GRV-...` ID.
- Automatic multi-department decomposition (e.g., burst water pipe + road + streetlight).
- Strict upstream dependency enforcement (`409 Conflict` if prerequisite incomplete).
- Parent grievance closure guard (`409 Conflict` if any linked task incomplete).
- Hand-off loop detection (`A -> B -> A` with unchanged `progress_version`):
  immediately sets `LOOP_ESCALATED`, freezes transfers, assigns Senior Officer,
  preserves full `transfer_history`, and logs `HANDOFF_LOOP_STOPPED` in the audit ledger.
"""

from __future__ import annotations

import json
import threading
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app.clock import now_iso, now_utc

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
STORE_FILE = DATA_DIR / "ext3_tasks_store.json"
SENIOR_ESCALATION_OFFICER = "District Nodal / Senior Escalation Officer"

VALID_STATUSES = {"READY", "BLOCKED", "IN_PROGRESS", "COMPLETED", "LOOP_ESCALATED"}

_LOCK = threading.RLock()
_TASKS_BY_ID: Dict[str, Dict[str, Any]] = {}
_PERSISTENCE_ENABLED = True


class TaskConflictError(Exception):
    """Raised when a dependency, closure, or frozen-loop rule is violated (HTTP 409)."""


class TaskNotFoundError(Exception):
    """Raised when a task ID does not exist (HTTP 404)."""


def _load_from_disk() -> None:
    if not _PERSISTENCE_ENABLED or not STORE_FILE.exists():
        return
    try:
        raw = json.loads(STORE_FILE.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            _TASKS_BY_ID.clear()
            _TASKS_BY_ID.update(raw)
    except Exception:
        pass


def _save_to_disk() -> None:
    if not _PERSISTENCE_ENABLED:
        return
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        STORE_FILE.write_text(json.dumps(_TASKS_BY_ID, indent=2), encoding="utf-8")
    except Exception:
        pass


def reset_ext3_store(*, persist: bool = True) -> None:
    """Clear task store (for isolated pytest runs)."""
    global _PERSISTENCE_ENABLED
    with _LOCK:
        _PERSISTENCE_ENABLED = persist
        _TASKS_BY_ID.clear()
        if persist and STORE_FILE.exists():
            _save_to_disk()


_load_from_disk()


def _recompute_downstream(grievance_id: str) -> List[str]:
    """Unlock any BLOCKED task whose prerequisites are now all COMPLETED."""
    unlocked: List[str] = []
    gid_tasks = [t for t in _TASKS_BY_ID.values() if t["grievance_id"] == grievance_id]
    by_id = {t["task_id"]: t for t in gid_tasks}

    for task in gid_tasks:
        if task["status"] != "BLOCKED":
            continue
        deps = task.get("depends_on_task_ids") or []
        if deps and all(by_id.get(d, {}).get("status") == "COMPLETED" for d in deps):
            task["status"] = "READY"
            task["updated_at"] = now_iso()
            unlocked.append(task["task_id"])
    return unlocked


def _safe_audit(
    store: Any,
    *,
    grievance_id: str,
    actor: str,
    tool_or_action: str,
    policy_rule_applied: str,
    reasoning: str,
) -> None:
    if store is None:
        return
    try:
        from app.agents.action_agent import record_audit_entry

        record_audit_entry(
            store=store,
            grievance_id=grievance_id,
            actor=actor,
            model_or_agent="ext3_task_dag",
            confidence=1.0,
            tool_or_action=tool_or_action,
            policy_rule_applied=policy_rule_applied,
            reasoning=reasoning,
        )
    except Exception:
        pass


def list_tasks(grievance_id: str) -> List[Dict[str, Any]]:
    """Return all linked tasks for a grievance ID, preserving creation order."""
    with _LOCK:
        tasks = [
            dict(t)
            for t in _TASKS_BY_ID.values()
            if t["grievance_id"] == grievance_id
        ]
    tasks.sort(key=lambda t: t.get("created_at", ""))
    return tasks


def get_task(task_id: str) -> Dict[str, Any]:
    with _LOCK:
        task = _TASKS_BY_ID.get(task_id)
        if not task:
            raise TaskNotFoundError(f"Task '{task_id}' not found.")
        return dict(task)


def get_incomplete_tasks(grievance_id: str) -> List[Dict[str, Any]]:
    """Return all linked tasks that are NOT yet COMPLETED."""
    return [t for t in list_tasks(grievance_id) if t["status"] != "COMPLETED"]


def create_task(
    *,
    grievance_id: str,
    title: str,
    department_id: str,
    owner_name: str = "Duty Officer",
    deadline: Optional[str] = None,
    depends_on_task_ids: Optional[List[str]] = None,
    store: Any = None,
) -> Dict[str, Any]:
    deps = list(depends_on_task_ids or [])
    with _LOCK:
        # Validate prerequisites exist & determine initial status
        initial_status = "READY"
        for dep_id in deps:
            dep_task = _TASKS_BY_ID.get(dep_id)
            if not dep_task:
                raise TaskNotFoundError(f"Prerequisite task '{dep_id}' not found.")
            if dep_task["status"] != "COMPLETED":
                initial_status = "BLOCKED"

        tid = f"TSK-{uuid.uuid4().hex[:8].upper()}"
        ts = now_iso()
        due = deadline or (now_utc() + timedelta(days=2)).isoformat()
        task: Dict[str, Any] = {
            "task_id": tid,
            "grievance_id": grievance_id,
            "title": title.strip(),
            "department_id": department_id.strip(),
            "owner_name": owner_name.strip() or "Duty Officer",
            "deadline": due,
            "status": initial_status,
            "depends_on_task_ids": deps,
            "progress_version": 1,
            "progress_notes": [],
            "transfer_history": [],
            "responsible_senior_officer": None,
            "created_at": ts,
            "updated_at": ts,
        }
        _TASKS_BY_ID[tid] = task
        _save_to_disk()

    _safe_audit(
        store,
        grievance_id=grievance_id,
        actor="AI_SYSTEM",
        tool_or_action="task_created",
        policy_rule_applied="EXT3_MULTI_DEPT_DAG",
        reasoning=f"Created linked task {tid} ({department_id}) status={initial_status} deps={deps}.",
    )
    return dict(task)


def decompose_grievance_tasks(
    grievance_id: str,
    text: str,
    *,
    base_deadline_days: int = 3,
    store: Any = None,
) -> Tuple[List[Dict[str, Any]], bool]:
    """Automatically decompose a multi-department complaint into linked DAG tasks.

    Returns (tasks, created_new). Idempotent: returns existing tasks if already created.
    """
    existing = list_tasks(grievance_id)
    if existing:
        return existing, False

    lower = (text or "").lower()
    has_water = any(k in lower for k in ("water", "pipe", "leak", "burst", "pani", "पाणी"))
    has_elec = any(k in lower for k in ("light", "street", "electric", "pole", "wire", "power", "वीज", "लाईट"))
    has_road = any(k in lower for k in ("road", "pothole", "asphalt", "damaged road", "rasta", "रस्ता"))

    now = now_utc()
    created: List[Dict[str, Any]] = []

    if has_water and (has_road or has_elec):
        t_water = create_task(
            grievance_id=grievance_id,
            title="Pipe Repair & Leakage Shutdown",
            department_id="DEPT_WATER",
            owner_name="Water Supply Engineer",
            deadline=(now + timedelta(days=min(2, base_deadline_days))).isoformat(),
            depends_on_task_ids=[],
            store=store,
        )
        created.append(t_water)
        if has_elec:
            t_elec = create_task(
                grievance_id=grievance_id,
                title="Streetlight & Electrical Safety Inspection",
                department_id="DEPT_ELEC",
                owner_name="Electrical Junior Engineer",
                deadline=(now + timedelta(days=min(2, base_deadline_days))).isoformat(),
                depends_on_task_ids=[],
                store=store,
            )
            created.append(t_elec)
        if has_road:
            t_road = create_task(
                grievance_id=grievance_id,
                title="Road Surface Excavation & Restoration",
                department_id="DEPT_ROADS",
                owner_name="Public Works Road Engineer",
                deadline=(now + timedelta(days=max(4, base_deadline_days))).isoformat(),
                depends_on_task_ids=[t_water["task_id"]],
                store=store,
            )
            created.append(t_road)
        return created, True

    # Default multi-dept check: if any two distinct categories detected
    if sum([has_water, has_elec, has_road]) >= 2:
        first_id = None
        for flag, title, dept, owner in [
            (has_water, "Water Supply Inspection", "DEPT_WATER", "Water Supply Engineer"),
            (has_elec, "Electrical Safety Inspection", "DEPT_ELEC", "Electrical Junior Engineer"),
            (has_road, "Road Surface Restoration", "DEPT_ROADS", "Public Works Road Engineer"),
        ]:
            if flag:
                deps = [first_id] if first_id and dept == "DEPT_ROADS" else []
                t = create_task(
                    grievance_id=grievance_id,
                    title=title,
                    department_id=dept,
                    owner_name=owner,
                    deadline=(now + timedelta(days=base_deadline_days)).isoformat(),
                    depends_on_task_ids=deps,
                    store=store,
                )
                if first_id is None:
                    first_id = t["task_id"]
                created.append(t)
        return created, True

    return [], False


def update_task_status(
    task_id: str,
    new_status: str,
    *,
    progress_note: Optional[str] = None,
    owner_name: Optional[str] = None,
    actor: str = "HUMAN_OFFICER",
    store: Any = None,
) -> Dict[str, Any]:
    """Update a task's status while enforcing strict upstream dependencies."""
    target = (new_status or "").strip().upper()
    if target not in VALID_STATUSES:
        raise ValueError(f"Invalid status '{new_status}'. Allowed: {sorted(VALID_STATUSES)}")

    with _LOCK:
        task = _TASKS_BY_ID.get(task_id)
        if not task:
            raise TaskNotFoundError(f"Task '{task_id}' not found.")

        deps = task.get("depends_on_task_ids") or []
        if target in {"IN_PROGRESS", "COMPLETED"} and deps:
            blocking = []
            for dep_id in deps:
                dep = _TASKS_BY_ID.get(dep_id)
                if dep and dep["status"] != "COMPLETED":
                    blocking.append(f"{dep['task_id']} ({dep['title']} - {dep['status']})")
            if blocking:
                raise TaskConflictError(
                    f"Cannot move task '{task['task_id']}' to {target}: blocked by incomplete upstream task(s): "
                    + ", ".join(blocking)
                )

        old_status = task["status"]
        task["status"] = target
        if owner_name:
            task["owner_name"] = owner_name.strip()
        if progress_note and progress_note.strip():
            task["progress_notes"].append(
                {
                    "note": progress_note.strip(),
                    "timestamp": now_iso(),
                    "actor": actor,
                }
            )
            task["progress_version"] = int(task.get("progress_version", 1)) + 1
        elif old_status != target and target in {"IN_PROGRESS", "COMPLETED"}:
            task["progress_version"] = int(task.get("progress_version", 1)) + 1

        task["updated_at"] = now_iso()
        unlocked = _recompute_downstream(task["grievance_id"]) if target == "COMPLETED" else []
        _save_to_disk()
        result = dict(task)
        result["unlocked_task_ids"] = unlocked

    _safe_audit(
        store,
        grievance_id=result["grievance_id"],
        actor=actor,
        tool_or_action="task_status_updated",
        policy_rule_applied="EXT3_DEPENDENCY_GATE",
        reasoning=(
            f"Task {task_id} ({result['department_id']}) {old_status} -> {target} "
            f"(progress_v={result['progress_version']}). Unlocked: {unlocked or 'none'}."
        ),
    )
    return result


def transfer_task(
    task_id: str,
    to_dept: str,
    reason: str = "Reassigned for department action",
    *,
    actor: str = "HUMAN_OFFICER",
    store: Any = None,
) -> Dict[str, Any]:
    """Transfer a task to another department with strict A -> B -> A loop breaking."""
    dest = (to_dept or "").strip()
    if not dest:
        raise ValueError("Target department 'to_dept' is required.")

    with _LOCK:
        task = _TASKS_BY_ID.get(task_id)
        if not task:
            raise TaskNotFoundError(f"Task '{task_id}' not found.")

        if task["status"] == "LOOP_ESCALATED":
            raise TaskConflictError(
                f"Transfers frozen: Task '{task_id}' is LOOP_ESCALATED and assigned to "
                f"{task.get('responsible_senior_officer') or SENIOR_ESCALATION_OFFICER}."
            )

        from_dept = task["department_id"]
        if dest == from_dept:
            raise TaskConflictError(
                f"Task '{task_id}' is already assigned to department '{from_dept}'."
            )

        curr_ver = int(task.get("progress_version", 1))
        history = task.setdefault("transfer_history", [])

        # Check if dest already held this task at the SAME progress_version (unchanged loop)
        prior_same_ver_depts = set()
        for h in history:
            if int(h.get("progress_version", 1)) == curr_ver:
                prior_same_ver_depts.add(h.get("from_dept"))
                prior_same_ver_depts.add(h.get("to_dept"))

        loop_detected = dest in prior_same_ver_depts
        entry = {
            "from_dept": from_dept,
            "to_dept": dest,
            "reason": (reason or "").strip() or "Department hand-off",
            "progress_version": curr_ver,
            "timestamp": now_iso(),
            "actor": actor,
            "loop_detected": loop_detected,
        }
        history.append(entry)

        if loop_detected:
            task["status"] = "LOOP_ESCALATED"
            task["responsible_senior_officer"] = SENIOR_ESCALATION_OFFICER
            task["updated_at"] = now_iso()
            _save_to_disk()
            result = dict(task)
            result["loop_detected"] = True
            _safe_audit(
                store,
                grievance_id=result["grievance_id"],
                actor="AI_SYSTEM",
                tool_or_action="HANDOFF_LOOP_STOPPED",
                policy_rule_applied="EXT3_LOOP_BREAKER",
                reasoning=(
                    f"Blocked unchanged bounce loop on task {task_id} "
                    f"({from_dept} -> {dest} at progress_v={curr_ver}). "
                    f"Frozen transfers and escalated to {SENIOR_ESCALATION_OFFICER}."
                ),
            )
            return result

        task["department_id"] = dest
        task["updated_at"] = now_iso()
        _save_to_disk()
        result = dict(task)
        result["loop_detected"] = False

    _safe_audit(
        store,
        grievance_id=result["grievance_id"],
        actor=actor,
        tool_or_action="task_transferred",
        policy_rule_applied="EXT3_HANDOFF_TRACKED",
        reasoning=(
            f"Task {task_id} transferred {from_dept} -> {dest} "
            f"(progress_v={curr_ver}). Reason: {entry['reason']}."
        ),
    )
    return result
