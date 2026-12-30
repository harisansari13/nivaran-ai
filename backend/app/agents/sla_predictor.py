"""Node 4 — Predictive SLA Intelligence & Chronic Recurrence Escalation."""

import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.database import DataStore
from app.utils import TraceRecorder


def _parse_dt(val: Any) -> Optional[datetime]:
    if not val:
        return None
    s = str(val).strip()
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        for fmt in ("%Y-%m-%d", "%d-%m-%Y"):
            try:
                return datetime.strptime(s[:10], fmt).replace(tzinfo=timezone.utc)
            except ValueError:
                continue
    return None


def evaluate_sla_intelligence(
    store: DataStore,
    category_id: str,
    taluka: str,
    sla_days: int,
    submission_date: datetime,
    duplicate_count: int = 0,
) -> Dict[str, Any]:
    """Compute historical avg resolution duration, chronic recurrence, and SLA breach risk."""
    cat_history = store.list_history(category_id=category_id, limit=500)
    taluka_norm = (taluka or "").strip().lower()

    all_durations: List[float] = []
    taluka_durations: List[float] = []
    taluka_history_count = 0
    taluka_breaches = 0

    for row in cat_history:
        is_same_taluka = (row.get("broad_location_taluka") or "").strip().lower() == taluka_norm
        if is_same_taluka:
            taluka_history_count += 1

        sub_dt = _parse_dt(row.get("submission_date"))
        res_dt = _parse_dt(row.get("resolution_date"))
        if sub_dt and res_dt and res_dt >= sub_dt:
            days = max(0.5, (res_dt - sub_dt).total_seconds() / 86400.0)
            all_durations.append(days)
            if is_same_taluka:
                taluka_durations.append(days)
                if days > sla_days:
                    taluka_breaches += 1

    sample = taluka_durations if len(taluka_durations) >= 2 else all_durations
    avg_duration = round(sum(sample) / len(sample), 2) if sample else float(sla_days)

    # Check open active cases in same category & taluka for chronic recurrence
    open_same_area = [
        g
        for g in store.list_grievances(category_id=category_id, taluka=taluka)
        if (g.get("status") or "").upper() not in {"RESOLVED", "AUTO_RESOLVED", "VERIFIED_RESOLVED", "CLOSED"}
    ]

    chronic_recurrence = (
        len(open_same_area) >= 2
        or duplicate_count >= 1
        or (taluka_history_count >= 3 and taluka_breaches >= 2)
    )

    due_date = submission_date + timedelta(days=sla_days)
    now = datetime.now(timezone.utc)
    elapsed_days = max(0.0, (now - submission_date).total_seconds() / 86400.0)

    breach_predicted = avg_duration > sla_days
    already_breached = now >= due_date

    sla_breach_risk = bool(breach_predicted or chronic_recurrence or already_breached)
    escalation_level = 2 if already_breached else (1 if sla_breach_risk else 0)

    reasons: List[str] = []
    if already_breached:
        reasons.append(
            f"Demo SLA deadline ({sla_days}d) already exceeded (elapsed {elapsed_days:.1f}d)."
        )
    if breach_predicted:
        reasons.append(
            f"Historical avg resolution ({avg_duration}d across {len(sample)} cases) exceeds demo SLA ({sla_days}d)."
        )
    if chronic_recurrence:
        if taluka_history_count > 0:
            reasons.append(
                f"Chronic recurrence detected in {taluka} for {category_id} "
                f"({len(open_same_area)} open active, {taluka_breaches}/{taluka_history_count} historical SLA breaches)."
            )
        else:
            reasons.append(
                f"Chronic recurrence detected in {taluka} for {category_id} "
                f"({len(open_same_area)} open active)."
            )
    if not sla_breach_risk:
        reasons.append(
            f"On track: historical avg {avg_duration}d within demo SLA ({sla_days}d) across {len(sample)} cases."
        )

    return {
        "due_date": due_date,
        "predicted_duration_days": avg_duration,
        "chronic_recurrence": chronic_recurrence,
        "sla_breach_risk": sla_breach_risk,
        "already_breached": already_breached,
        "escalation_level": escalation_level,
        "sla_alert_reason": " ".join(reasons),
        "sample_size": len(sample),
    }


def sla_predictor_node(
    state: Dict[str, Any], store: DataStore, tracer: TraceRecorder
) -> Dict[str, Any]:
    """LangGraph Node 4 — Predictive SLA Intelligence."""
    started = time.perf_counter()

    sub_dt = state.get("submission_date") or datetime.now(timezone.utc)
    if isinstance(sub_dt, str):
        sub_dt = _parse_dt(sub_dt) or datetime.now(timezone.utc)
    if sub_dt.tzinfo is None:
        sub_dt = sub_dt.replace(tzinfo=timezone.utc)

    sla_info = evaluate_sla_intelligence(
        store=store,
        category_id=state["category_id"],
        taluka=state["broad_location_taluka"],
        sla_days=int(state["sla_days"]),
        submission_date=sub_dt,
        duplicate_count=len(state.get("duplicate_candidates") or []),
    )

    status = state["status"]
    requires_human_review = bool(state.get("requires_human_review", False))
    resolution_text = state.get("resolution_text")
    policy_gate_reason = state.get("policy_gate_reason", "")

    escalation_level = int(sla_info.get("escalation_level", 0))
    if str(status).upper() == "DISPUTED_REOPENED":
        escalation_level = 2

    # Escalate PROPOSED_RESOLUTION (or legacy AUTO_RESOLVED) -> HUMAN_REVIEW if SLA breach risk is flagged
    if sla_info["sla_breach_risk"] and status in {"PROPOSED_RESOLUTION", "AUTO_RESOLVED"}:
        status = "HUMAN_REVIEW"
        requires_human_review = True
        resolution_text = None
        policy_gate_reason = (
            f"{policy_gate_reason} Escalated to HUMAN_REVIEW (L{escalation_level}) by SLA Predictor: "
            f"{sla_info['sla_alert_reason']}"
        ).strip()

    tracer.add_span(
        agent_name="sla_predictor_node",
        tool_action="predict_sla_breach_and_chronic_recurrence",
        status="SLA_BREACH_RISK" if sla_info["sla_breach_risk"] else "SLA_ON_TRACK",
        confidence=0.90 if sla_info["sample_size"] > 0 else 0.70,
        policy_rule="WORKFLOW_STEP_7_PREDICTIVE_SLA_ESCALATION",
        input_summary={
            "category_id": state["category_id"],
            "broad_location_taluka": state["broad_location_taluka"],
            "demo_sla_days": state["sla_days"],
        },
        output_summary={
            "sla_breach_risk": sla_info["sla_breach_risk"],
            "escalation_level": escalation_level,
            "predicted_duration_days": sla_info["predicted_duration_days"],
            "chronic_recurrence": sla_info["chronic_recurrence"],
            "due_date": sla_info["due_date"].isoformat(),
            "post_sla_status": status,
        },
        started_at=started,
    )

    return {
        **state,
        "submission_date": sub_dt,
        "due_date": sla_info["due_date"],
        "predicted_duration_days": sla_info["predicted_duration_days"],
        "sla_breach_risk": sla_info["sla_breach_risk"],
        "escalation_level": escalation_level,
        "sla_alert_reason": sla_info["sla_alert_reason"],
        "status": status,
        "requires_human_review": requires_human_review,
        "resolution_text": resolution_text,
        "policy_gate_reason": policy_gate_reason,
    }
