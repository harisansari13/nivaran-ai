"""Extension 07: Centralized Simulated Clock Engine.

Provides a thread-safe `now_utc()` helper supporting demo/test time advances
(`+hours` / `+days`) without ever mutating a grievance's original `created_at`
timestamp.
"""

from __future__ import annotations

import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Dict

_CLOCK_LOCK = threading.Lock()
_OFFSET_SECONDS: float = 0.0


def now_utc() -> datetime:
    """Return the current UTC datetime adjusted by the simulated clock offset."""
    with _CLOCK_LOCK:
        offset = _OFFSET_SECONDS
    return datetime.now(timezone.utc) + timedelta(seconds=offset)


def now_iso() -> str:
    """Return the current simulated UTC time as an ISO-8601 string."""
    return now_utc().isoformat()


def get_clock_state() -> Dict[str, Any]:
    """Return the current simulated clock state and offset metadata."""
    with _CLOCK_LOCK:
        offset_s = _OFFSET_SECONDS
    real_now = datetime.now(timezone.utc)
    sim_now = real_now + timedelta(seconds=offset_s)
    return {
        "simulated_now": sim_now.isoformat(),
        "real_now": real_now.isoformat(),
        "offset_seconds": offset_s,
        "offset_hours": round(offset_s / 3600.0, 2),
        "offset_days": round(offset_s / 86400.0, 2),
        "is_simulated": abs(offset_s) > 0.001,
    }


def advance_clock(*, hours: float = 0.0, days: float = 0.0) -> Dict[str, Any]:
    """Advance the simulated clock forward by the requested hours and/or days."""
    delta_s = float(hours) * 3600.0 + float(days) * 86400.0
    if delta_s <= 0:
        raise ValueError("Clock advance must be positive (hours or days > 0).")
    with _CLOCK_LOCK:
        global _OFFSET_SECONDS
        _OFFSET_SECONDS += delta_s
    return get_clock_state()


def reset_clock() -> Dict[str, Any]:
    """Reset the simulated clock offset back to real wall-clock UTC time."""
    with _CLOCK_LOCK:
        global _OFFSET_SECONDS
        _OFFSET_SECONDS = 0.0
    return get_clock_state()
