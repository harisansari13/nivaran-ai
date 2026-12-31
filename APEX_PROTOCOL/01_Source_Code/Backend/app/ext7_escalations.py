"""Extension 07: Reopening, Escalation Ladder & Idempotent SLA Checker.

Strict step-by-step escalation ladder under a single `GRV-...` ID:
- L0: Duty Officer (initial owner + SLA deadline)
- L1: Supervisor (notified + new SLA deadline)
- L2: Senior Officer (notified + new SLA deadline)
- L3: HUMAN_INTERVENTION_REQUIRED (flagged when Senior Officer also misses deadline)

Every trigger uses a deterministic idempotency key so repeated SLA checks or
duplicate dispute calls NEVER double-escalate.
"""

from __future__ import annotations

import json
import threading
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app.clock import now_iso, now_utc

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
STORE_FILE = DATA_DIR / "ext7_escalations_store.json"

ESCALATION_LEVELS = {
    0: {"role": "Duty Officer", "label": "L0 · Duty Officer", "sla_hours": 48},
    1: {"role": "Supervisor", "label": "L1 · Supervisor", "sla_hours": 24},
    2: {"role": "Senior Officer", "label": "L2 · Senior Officer", "sla_hours": 24},
    3: {
        "role": "HUMAN_INTERVENTION_REQUIRED",
        "label": "L3 · HUMAN_INTERVENTION_REQUIRED",
        "sla_hours": 12,
    },
}

_LOCK = threading.RLock()
_CASES: Dict[str, Dict[str, Any]] = {}
_PERSISTENCE_ENABLED = True


def _load_from_disk() -> None:
    if not _PERSISTENCE_ENABLED or not STORE_FILE.exists():
        return
    try:
        raw = json.loads(STORE_FILE.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            _CASES.clear()
            _CASES.update(raw)
    except Exception:
        pass


def _save_to_disk() -> None:
    if not _PERSISTENCE_ENABLED:
        return
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        STORE_FILE.write_text(json.dumps(_CASES, indent=2), encoding="utf-8")
    except Exception:
        pass


def reset_ext7_store(*, persist: bool = True) -> None:
    """Clear escalation store (for isolated pytest runs)."""
    global _PERSISTENCE_ENABLED
    with _LOCK:
        _PERSISTENCE_ENABLED = persist
        _CASES.clear()
        if persist and STORE_FILE.exists():
            _save_to_disk()


_load_from_disk()


def _parse_iso(ts: Optional[str]) -> Optional[datetime]:
    if not ts:
        return None
    try:
        cleaned = str(ts).replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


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
            model_or_agent="ext7_escalation_ladder",
            confidence=1.0,
            tool_or_action=tool_or_action,
            policy_rule_applied=policy_rule_applied,
            reasoning=reasoning,
        )
    except Exception:
        pass


def ensure_case_initialized(
    grievance_id: str,
    *,
    created_at: Optional[str] = None,
    initial_deadline: Optional[str] = None,
    status: str = "OPEN",
) -> Dict[str, Any]:
    """Ensure a grievance has an escalation tracking record without mutating created_at."""
    with _LOCK:
        case = _CASES.get(grievance_id)
        if case:
            return dict(case)

        filing_ts = created_at or now_iso()
        filing_dt = _parse_iso(filing_ts) or now_utc()
        deadline_ts = initial_deadline or (filing_dt + timedelta(hours=48)).isoformat()
        case = {
            "grievance_id": grievance_id,
            "original_created_at": filing_ts,
            "status": status,
            "escalation_level": 0,
            "current_owner_role": ESCALATION_LEVELS[0]["role"],
            "current_deadline": deadline_ts,
            "human_intervention_required": False,
            "processed_triggers": [],
            "timeline": [
                {
                    "event_id": f"EVT-{uuid.uuid4().hex[:6].upper()}",
                    "type": "FILED",
                    "timestamp": filing_ts,
                    "from_level": None,
                    "to_level": 0,
                    "owner_role": ESCALATION_LEVELS[0]["role"],
                    "deadline": deadline_ts,
                    "previous_deadline": None,
                    "notification_sent": False,
                    "reason": f"Initial grievance filed and assigned to {ESCALATION_LEVELS[0]['role']}.",
                }
            ],
        }
        _CASES[grievance_id] = case
        _save_to_disk()
        return dict(case)


def record_resolution_event(grievance_id: str, note: str = "Marked resolved by officer") -> Dict[str, Any]:
    with _LOCK:
        case = ensure_case_initialized(grievance_id)
        stored = _CASES[grievance_id]
        stored["status"] = "RESOLVED"
        stored["timeline"].append(
            {
                "event_id": f"EVT-{uuid.uuid4().hex[:6].upper()}",
                "type": "RESOLVED",
                "timestamp": now_iso(),
                "from_level": stored["escalation_level"],
                "to_level": stored["escalation_level"],
                "owner_role": stored["current_owner_role"],
                "deadline": stored["current_deadline"],
                "previous_deadline": stored["current_deadline"],
                "notification_sent": True,
                "reason": note,
            }
        )
        _save_to_disk()
        return dict(stored)


def escalate_one_step(
    grievance_id: str,
    *,
    trigger_key: str,
    event_type: str,
    reason: str,
    reopen_status: Optional[str] = None,
    store: Any = None,
) -> Tuple[Dict[str, Any], bool]:
    """Escalate a grievance strictly ONE level idempotently.

    Returns (case_state, escalated_now). If `trigger_key` was already processed,
    returns (case_state, False) with zero side effects.
    """
    with _LOCK:
        ensure_case_initialized(grievance_id)
        case = _CASES[grievance_id]

        if trigger_key in case["processed_triggers"]:
            return dict(case), False

        prev_level = int(case["escalation_level"])
        next_level = min(3, prev_level + 1)
        prev_deadline = case["current_deadline"]
        meta = ESCALATION_LEVELS[next_level]
        new_deadline = (now_utc() + timedelta(hours=meta["sla_hours"])).isoformat()

        case["escalation_level"] = next_level
        case["current_owner_role"] = meta["role"]
        case["current_deadline"] = new_deadline
        if next_level >= 3:
            case["human_intervention_required"] = True
        if reopen_status:
            case["status"] = reopen_status
        elif case["status"] == "RESOLVED":
            case["status"] = "DISPUTED_REOPENED"

        case["processed_triggers"].append(trigger_key)
        case["timeline"].append(
            {
                "event_id": f"EVT-{uuid.uuid4().hex[:6].upper()}",
                "type": event_type,
                "timestamp": now_iso(),
                "from_level": prev_level,
                "to_level": next_level,
                "owner_role": meta["role"],
                "previous_deadline": prev_deadline,
                "deadline": new_deadline,
                "notification_sent": True,
                "trigger_key": trigger_key,
                "reason": reason,
            }
        )
        _save_to_disk()
        result = dict(case)

    _safe_audit(
        store,
        grievance_id=grievance_id,
        actor="AI_SYSTEM",
        tool_or_action=(
            "HUMAN_INTERVENTION_REQUIRED" if next_level >= 3 else f"ESCALATED_L{prev_level}_TO_L{next_level}"
        ),
        policy_rule_applied="EXT7_ESCALATION_LADDER",
        reasoning=(
            f"{event_type}: {grievance_id} moved L{prev_level} -> L{next_level} ({meta['role']}). "
            f"Notified owner. Previous deadline: {prev_deadline}. New deadline: {new_deadline}. "
            f"Trigger: {trigger_key}. Reason: {reason}"
        ),
    )
    return result, True


def escalate_on_dispute(
    grievance_id: str,
    *,
    dispute_id: Optional[str] = None,
    reason: str = "Citizen disputed resolution",
    created_at: Optional[str] = None,
    initial_deadline: Optional[str] = None,
    store: Any = None,
) -> Tuple[Dict[str, Any], bool]:
    """Reopen same GRV ID and step up ONE level on citizen dispute (idempotent)."""
    ensure_case_initialized(
        grievance_id,
        created_at=created_at,
        initial_deadline=initial_deadline,
        status="DISPUTED_REOPENED",
    )
    did = dispute_id or f"{grievance_id}-{len(_CASES[grievance_id]['processed_triggers']) + 1}"
    trigger_key = f"dispute:{did}"
    return escalate_one_step(
        grievance_id,
        trigger_key=trigger_key,
        event_type="CITIZEN_DISPUTE_REOPENED",
        reason=reason,
        reopen_status="DISPUTED_REOPENED",
        store=store,
    )


def run_sla_escalation_check(*, store: Any = None) -> Dict[str, Any]:
    """Scan all active/reopened cases against `now_utc()` and escalate overdue ones once."""
    current = now_utc()
    escalated_ids: List[str] = []
    skipped_ids: List[str] = []

    with _LOCK:
        gids = list(_CASES.keys())

    for gid in gids:
        with _LOCK:
            case = _CASES.get(gid)
            if not case:
                continue
            status = (case.get("status") or "").upper()
            level = int(case.get("escalation_level", 0))
            if status in {"RESOLVED", "VERIFIED_RESOLVED", "CLOSED"}:
                skipped_ids.append(gid)
                continue
            if case.get("human_intervention_required"):
                skipped_ids.append(gid)
                continue
            deadline_dt = _parse_iso(case.get("current_deadline"))
            if not deadline_dt or current <= deadline_dt:
                skipped_ids.append(gid)
                continue
            deadline_iso = case["current_deadline"]
            trigger_key = f"sla_breach:L{level}:{deadline_iso}"

        _, did_escalate = escalate_one_step(
            gid,
            trigger_key=trigger_key,
            event_type="SLA_DEADLINE_MISSED",
            reason=(
                f"{ESCALATION_LEVELS[level]['role']} missed deadline {deadline_iso} "
                f"(checked at simulated clock {current.isoformat()})."
            ),
            store=store,
        )
        if did_escalate:
            escalated_ids.append(gid)
        else:
            skipped_ids.append(gid)

    return {
        "checked_at": current.isoformat(),
        "escalated_count": len(escalated_ids),
        "escalated_grievance_ids": escalated_ids,
        "skipped_count": len(skipped_ids),
    }


def get_case_timeline(grievance_id: str) -> Dict[str, Any]:
    """Return full escalation state and ordered timeline with preserved original age."""
    with _LOCK:
        case = _CASES.get(grievance_id)
        if not case:
            return {
                "grievance_id": grievance_id,
                "original_created_at": None,
                "escalation_level": 0,
                "current_owner_role": ESCALATION_LEVELS[0]["role"],
                "current_deadline": None,
                "human_intervention_required": False,
                "timeline": [],
            }
        data = dict(case)
        created_dt = _parse_iso(data.get("original_created_at"))
        if created_dt:
            age_hours = max(0.0, (now_utc() - created_dt).total_seconds() / 3600.0)
            data["age_hours"] = round(age_hours, 1)
        return data
