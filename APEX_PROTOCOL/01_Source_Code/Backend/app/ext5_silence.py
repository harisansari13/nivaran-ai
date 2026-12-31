"""Extension 05: Silent Citizen Handling (Silence NEVER Counts as Resolution).

Features:
- Detects open grievances awaiting citizen reply (`missing_required_fields` or
  `PROPOSED_RESOLUTION` / `AUTO_RESOLVED`) past threshold using `clock.now_utc()`.
- Sends & logs an idempotent `CITIZEN_REMINDER_SENT` entry.
- Flags `urgent_human_attention = True` for Urgent/High/Critical silent cases.
- HARD INVARIANT: NEVER auto-closes or marks a grievance resolved due to silence.
"""

from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.clock import now_iso, now_utc
from app.ext7_escalations import ensure_case_initialized

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
STORE_FILE = DATA_DIR / "ext5_silence_store.json"

SILENCE_INVARIANT_NOTE = (
    "Awaiting Citizen Confirmation — Silence never counts as agreement that the problem is fixed."
)

_LOCK = threading.RLock()
_REMINDERS: Dict[str, List[Dict[str, Any]]] = {}
_URGENT_FLAGS: Dict[str, bool] = {}
_PERSISTENCE_ENABLED = True


def _load_from_disk() -> None:
    if not _PERSISTENCE_ENABLED or not STORE_FILE.exists():
        return
    try:
        raw = json.loads(STORE_FILE.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            _REMINDERS.clear()
            _REMINDERS.update(raw.get("reminders", {}))
            _URGENT_FLAGS.clear()
            _URGENT_FLAGS.update(raw.get("urgent_flags", {}))
    except Exception:
        pass


def _save_to_disk() -> None:
    if not _PERSISTENCE_ENABLED:
        return
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        STORE_FILE.write_text(
            json.dumps({"reminders": _REMINDERS, "urgent_flags": _URGENT_FLAGS}, indent=2),
            encoding="utf-8",
        )
    except Exception:
        pass


def reset_ext5_store(*, persist: bool = True) -> None:
    global _PERSISTENCE_ENABLED
    with _LOCK:
        _PERSISTENCE_ENABLED = persist
        _REMINDERS.clear()
        _URGENT_FLAGS.clear()
        if persist and STORE_FILE.exists():
            _save_to_disk()


_load_from_disk()


def _parse_dt(ts: Optional[Any]) -> Optional[datetime]:
    if not ts:
        return None
    if isinstance(ts, datetime):
        return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
    try:
        dt = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except Exception:
        return None


def check_silent_citizens(
    grievances: List[Dict[str, Any]],
    *,
    threshold_hours: float = 24.0,
    store: Any = None,
) -> Dict[str, Any]:
    """Find unanswered cases past threshold, send idempotent reminders, NEVER auto-close."""
    current = now_utc()
    reminders_sent: List[Dict[str, Any]] = []
    urgent_flagged_ids: List[str] = []
    checked_count = 0

    for g in grievances:
        gid = g.get("grievance_id")
        if not gid:
            continue
        status = str(g.get("status") or "").upper()
        missing = g.get("missing_required_fields") or []
        awaiting_citizen = status in {"PROPOSED_RESOLUTION", "AUTO_RESOLVED"} or bool(missing)
        if not awaiting_citizen:
            continue

        checked_count += 1
        ref_dt = _parse_dt(g.get("updated_at") or g.get("submission_date") or g.get("created_at"))
        if not ref_dt:
            continue

        elapsed_hours = (current - ref_dt).total_seconds() / 3600.0
        if elapsed_hours < threshold_hours:
            continue

        bucket_idx = int(elapsed_hours // max(1.0, threshold_hours))
        trigger_key = f"reminder:{gid}:bucket_{bucket_idx}"
        urgency = str(g.get("urgency") or "").upper()
        is_urgent = urgency in {"HIGH", "URGENT", "CRITICAL"}

        with _LOCK:
            existing_list = _REMINDERS.setdefault(gid, [])
            already_sent = any(r.get("trigger_key") == trigger_key for r in existing_list)
            if already_sent:
                continue

            reminder = {
                "grievance_id": gid,
                "trigger_key": trigger_key,
                "sent_at": now_iso(),
                "elapsed_hours": round(elapsed_hours, 1),
                "urgent_human_attention": is_urgent,
                "note": SILENCE_INVARIANT_NOTE,
            }
            existing_list.append(reminder)
            if is_urgent:
                _URGENT_FLAGS[gid] = True
                urgent_flagged_ids.append(gid)
            _save_to_disk()

        reminders_sent.append(reminder)

        # Log into Ext 07 timeline & audit ledger — NEVER auto-close!
        try:
            case = ensure_case_initialized(
                gid,
                created_at=str(g.get("submission_date") or g.get("created_at") or now_iso()),
                status=status or "OPEN",
            )
            case["timeline"].append(
                {
                    "event_id": f"REM-{bucket_idx}",
                    "type": "CITIZEN_REMINDER_SENT",
                    "timestamp": now_iso(),
                    "owner_role": "HUMAN_REVIEW" if is_urgent else "Duty Officer",
                    "notification_sent": True,
                    "reason": (
                        f"Citizen silent for {round(elapsed_hours, 1)}h. "
                        f"{SILENCE_INVARIANT_NOTE}"
                        + (" Flagged for Urgent Human Attention." if is_urgent else "")
                    ),
                }
            )
        except Exception:
            pass

        if store is not None:
            try:
                from app.agents.action_agent import record_audit_entry

                record_audit_entry(
                    store=store,
                    grievance_id=gid,
                    actor="AI_SYSTEM",
                    model_or_agent="ext5_silence_monitor",
                    confidence=1.0,
                    tool_or_action="CITIZEN_REMINDER_SENT",
                    policy_rule_applied="EXT5_SILENCE_NEVER_AUTO_CLOSES",
                    reasoning=(
                        f"Sent reminder ({trigger_key}) after {round(elapsed_hours, 1)}h silence. "
                        f"urgent_human_attention={is_urgent}. Case NOT auto-closed."
                    ),
                )
            except Exception:
                pass

    return {
        "checked_at": current.isoformat(),
        "threshold_hours": threshold_hours,
        "checked_count": checked_count,
        "reminders_sent_count": len(reminders_sent),
        "reminders_sent": reminders_sent,
        "urgent_flagged_ids": urgent_flagged_ids,
        "auto_closed_count": 0,  # Hard invariant
        "invariant_note": SILENCE_INVARIANT_NOTE,
    }


def get_silence_state() -> Dict[str, Any]:
    with _LOCK:
        return {
            "reminders": {k: list(v) for k, v in _REMINDERS.items()},
            "urgent_flags": dict(_URGENT_FLAGS),
            "invariant_note": SILENCE_INVARIANT_NOTE,
        }
