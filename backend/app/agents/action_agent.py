"""Node 5 — Autonomous Action, Mock Work-Orders, Escalations & Hash-Chained Audit Logs."""

import hashlib
import json
import threading
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.database import DataStore
from app.extensions.post_hooks import run_post_hooks_sync
from app.utils import TraceRecorder, mask_pii

_AUDIT_CHAIN_LOCK = threading.Lock()


def _normalize_audit_timestamp(ts_val: Any) -> Tuple[datetime, str]:
    """Normalize timestamp to UTC whole-second ISO ('YYYY-MM-DDTHH:MM:SSZ') for cross-DB hashing."""
    if isinstance(ts_val, datetime):
        dt = ts_val if ts_val.tzinfo else ts_val.replace(tzinfo=timezone.utc)
    elif ts_val:
        s = str(ts_val).strip()
        try:
            dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
        except ValueError:
            dt = datetime.now(timezone.utc)
    else:
        dt = datetime.now(timezone.utc)
    dt = dt.astimezone(timezone.utc).replace(microsecond=0)
    return dt, dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def compute_audit_hashes(
    *,
    prev_hash: str,
    actor_type: str,
    actor_id: str,
    action: str,
    affected_id: str,
    policy_rule: str,
    reasoning: str,
    timestamp_iso: str,
) -> Tuple[str, str]:
    """Compute canonical SHA-256 (payload_hash, entry_hash) for tamper-evident audit chaining."""
    canonical = {
        "actor_type": actor_type or "",
        "actor_id": actor_id or "",
        "action": action or "",
        "affected_id": affected_id or "",
        "policy_rule": policy_rule or "",
        "reasoning": reasoning or "",
        "timestamp": timestamp_iso,
    }
    encoded = json.dumps(
        canonical, sort_keys=True, ensure_ascii=False, separators=(",", ":")
    ).encode("utf-8")
    payload_hash = hashlib.sha256(encoded).hexdigest()
    entry_hash = hashlib.sha256(f"{prev_hash}:{payload_hash}".encode("utf-8")).hexdigest()
    return payload_hash, entry_hash


def verify_audit_ledger(store: DataStore) -> Dict[str, Any]:
    """Sequentially verify SHA-256 hash-chained audit logs, skipping legacy unhashed entries safely."""
    rows = store.list_audit_logs_chronological(limit=5000)
    expected_prev = "GENESIS"
    verified_chain_entries = 0
    legacy_unhashed_entries = 0
    first_tampered_id: Optional[str] = None
    head_hash: Optional[str] = None
    valid = True

    for row in rows:
        stored_entry = row.get("entry_hash")
        stored_payload = row.get("payload_hash")
        stored_prev = row.get("prev_hash")

        if not stored_entry and not stored_payload and not stored_prev:
            legacy_unhashed_entries += 1
            continue

        _, ts_iso = _normalize_audit_timestamp(row.get("created_at"))
        recomputed_payload, recomputed_entry = compute_audit_hashes(
            prev_hash=expected_prev,
            actor_type=str(row.get("actor") or ""),
            actor_id=str(row.get("model_or_agent") or ""),
            action=str(row.get("tool_or_action") or ""),
            affected_id=str(row.get("grievance_id") or ""),
            policy_rule=str(row.get("policy_rule_applied") or ""),
            reasoning=str(row.get("reasoning") or ""),
            timestamp_iso=ts_iso,
        )

        if (
            stored_prev != expected_prev
            or stored_payload != recomputed_payload
            or stored_entry != recomputed_entry
        ):
            valid = False
            first_tampered_id = str(row.get("log_id"))
            break

        verified_chain_entries += 1
        expected_prev = str(stored_entry)
        head_hash = str(stored_entry)

    return {
        "valid": valid,
        "total_entries": len(rows),
        "verified_chain_entries": verified_chain_entries,
        "legacy_unhashed_entries": legacy_unhashed_entries,
        "first_tampered_id": first_tampered_id,
        "head_hash": head_hash,
        "verified_at": datetime.now(timezone.utc).isoformat(),
    }


def record_audit_entry(
    store: DataStore,
    grievance_id: Optional[str],
    actor: str,
    model_or_agent: str,
    confidence: Optional[float],
    tool_or_action: str,
    policy_rule_applied: str,
    reasoning: str,
) -> Dict[str, Any]:
    """Insert an immutable, PII-safe, SHA-256 hash-chained audit entry into audit_logs."""
    safe_reasoning = mask_pii(reasoning)
    with _AUDIT_CHAIN_LOCK:
        ts_dt, ts_iso = _normalize_audit_timestamp(datetime.now(timezone.utc))
        latest = store.get_latest_chained_audit_log()
        prev_hash = str(latest["entry_hash"]) if (latest and latest.get("entry_hash")) else "GENESIS"
        payload_hash, entry_hash = compute_audit_hashes(
            prev_hash=prev_hash,
            actor_type=actor,
            actor_id=model_or_agent or "",
            action=tool_or_action,
            affected_id=grievance_id or "",
            policy_rule=policy_rule_applied or "",
            reasoning=safe_reasoning,
            timestamp_iso=ts_iso,
        )
        created_val: Any = ts_iso if store.using_supabase else ts_dt
        return store.insert_audit_log(
            {
                "grievance_id": grievance_id,
                "actor": actor,
                "model_or_agent": model_or_agent,
                "confidence": round(float(confidence), 3) if confidence is not None else None,
                "tool_or_action": tool_or_action,
                "policy_rule_applied": policy_rule_applied,
                "reasoning": safe_reasoning,
                "created_at": created_val,
                "prev_hash": prev_hash,
                "payload_hash": payload_hash,
                "entry_hash": entry_hash,
            }
        )


def dispatch_work_order(
    store: DataStore,
    grievance: Dict[str, Any],
    dept: Optional[Dict[str, Any]],
    action_type: str = "STANDARD_DISPATCH",
) -> Dict[str, Any]:
    """Create a mock department work-order & simulated webhook payload."""
    wo_id = f"WO-{uuid.uuid4().hex[:8].upper()}"
    dept_id = grievance["department_id"]
    webhook_id = dept.get("mock_webhook_id") if dept else f"WH-{dept_id}"
    dept_name = dept.get("department_name") if dept else dept_id
    locality = (
        "Protected Locality (Identity Hidden)"
        if grievance.get("identity_hiding")
        else grievance.get("broad_location_locality", "")
    )
    payload = {
        "grievance_id": grievance["grievance_id"],
        "department_id": dept_id,
        "department_name": dept_name,
        "assigned_officer": grievance.get("assigned_officer"),
        "category_id": grievance.get("category_id"),
        "broad_location_taluka": grievance.get("broad_location_taluka"),
        "broad_location_locality": locality,
        "urgency": grievance.get("urgency"),
        "priority_score": grievance.get("priority_score"),
        "sla_days_demo": grievance.get("sla_days"),
        "sla_breach_risk": bool(grievance.get("sla_breach_risk")),
        "action_type": action_type,
        "simulated_only": True,
    }
    return store.insert_work_order(
        {
            "work_order_id": wo_id,
            "grievance_id": grievance["grievance_id"],
            "department_id": dept_id,
            "mock_webhook_id": webhook_id,
            "action_type": action_type,
            "payload": payload,
            "status": "DISPATCHED",
        }
    )


def action_node(
    state: Dict[str, Any], store: DataStore, tracer: TraceRecorder
) -> Dict[str, Any]:
    """LangGraph Node 5 — Persist Grievance, Dispatch Work-Orders, and Log Audit Trail."""
    started = time.perf_counter()

    dept = store.get_department(state["department_id"])

    sub_dt = state["submission_date"]
    due_dt = state["due_date"]
    sub_val = sub_dt.isoformat() if store.using_supabase and isinstance(sub_dt, datetime) else sub_dt
    due_val = due_dt.isoformat() if store.using_supabase and isinstance(due_dt, datetime) else due_dt

    grievance_record: Dict[str, Any] = {
        "grievance_id": state["grievance_id"],
        "complaint_text": state["complaint_text"],
        "original_language": state["original_language"],
        "ai_summary": state["ai_summary"],
        "sentiment": state["sentiment"],
        "category_id": state["category_id"],
        "department_id": state["department_id"],
        "assigned_officer": state["assigned_officer"],
        "broad_location_taluka": state["broad_location_taluka"],
        "broad_location_locality": (
            "Protected Locality (Identity Hidden)"
            if state["identity_hiding"]
            else state["broad_location_locality"]
        ),
        "urgency": state["urgency"],
        "priority_score": state["priority_score"],
        "status": state["status"],
        "sensitive": state["sensitive"],
        "identity_hiding": state["identity_hiding"],
        "ai_confidence": state["ai_confidence"],
        "policy_gate_reason": state["policy_gate_reason"],
        "retrieved_case_ids": state.get("retrieved_case_ids") or [],
        "incident_id": state.get("incident_id"),
        "sla_days": state["sla_days"],
        "due_date": due_val,
        "sla_breach_risk": bool(state["sla_breach_risk"]),
        "escalation_level": int(state.get("escalation_level", 0)),
        "sla_alert_reason": state["sla_alert_reason"],
        "langfuse_trace_url": tracer.langfuse_trace_url,
        "resolution_text": state.get("resolution_text"),
        "embedding": state.get("embedding"),
        "submission_date": sub_val,
        "ai_predicted_category": state.get("ai_predicted_category"),
        "ai_predicted_department": state.get("ai_predicted_department"),
        "ai_predicted_priority": state.get("ai_predicted_priority"),
        "detected_language": state.get("detected_language") or state.get("original_language"),
        "human_overridden": bool(state.get("human_overridden", False)),
        "override_fields": state.get("override_fields") or [],
        "override_source": state.get("override_source"),
    }

    already_persisted = bool(state.get("already_persisted"))
    if not already_persisted:
        # Ensure parent grievance row exists for work_orders FK, keeping status non-terminal until traces/logs finish
        pre_record = dict(grievance_record)
        pre_record["status"] = "PROCESSING"
        store.upsert_grievance(pre_record)

    # Dispatch primary mock work-order
    primary_action = (
        "PROPOSED_RESOLUTION_DISPATCH"
        if state["status"] in {"PROPOSED_RESOLUTION", "AUTO_RESOLVED"}
        else "HUMAN_REVIEW_DISPATCH"
    )
    primary_wo = dispatch_work_order(store, grievance_record, dept, action_type=primary_action)
    created_work_orders = [primary_wo]

    # Plus an ESCALATION work-order when sla_breach_risk == True
    if state["sla_breach_risk"]:
        esc_wo = dispatch_work_order(store, grievance_record, dept, action_type="ESCALATION")
        created_work_orders.append(esc_wo)

    # Audit log entry under AI_SYSTEM
    policy_rule = (
        "SENSITIVE_HUMAN_REVIEW_GUARDRAIL"
        if state["sensitive"]
        else ("SLA_ESCALATION_AND_REVIEW" if state["sla_breach_risk"] else state["status"])
    )
    record_audit_entry(
        store=store,
        grievance_id=state["grievance_id"],
        actor="AI_SYSTEM",
        model_or_agent="gemini-2.5-flash / langgraph",
        confidence=state["ai_confidence"],
        tool_or_action="persist_grievance_and_dispatch_work_order",
        policy_rule_applied=policy_rule,
        reasoning=(
            f"Ticket {state['grievance_id']} routed to {state['department_id']} with status={state['status']}, "
            f"priority_score={state['priority_score']}, sla_breach_risk={state['sla_breach_risk']}, "
            f"incident_id={state.get('incident_id')}, work_orders={[w['work_order_id'] for w in created_work_orders]}."
        ),
    )

    tracer.add_span(
        agent_name="action_node",
        tool_action="insert_grievance_work_orders_and_audit",
        status="COMPLETED",
        confidence=state["ai_confidence"],
        policy_rule=policy_rule,
        input_summary={
            "grievance_id": state["grievance_id"],
            "status": state["status"],
            "sla_breach_risk": state["sla_breach_risk"],
        },
        output_summary={
            "work_order_ids": [w["work_order_id"] for w in created_work_orders],
            "action_types": [w["action_type"] for w in created_work_orders],
            "langfuse_trace_url": tracer.langfuse_trace_url,
        },
        started_at=started,
    )

    trace_id, langfuse_trace_url, spans = tracer.flush()
    store.save_local_trace(
        trace_id=trace_id,
        grievance_id=state["grievance_id"],
        langfuse_trace_url=langfuse_trace_url,
        spans=spans,
    )

    # Flip grievance to terminal status only AFTER work-orders, audit logs, and traces are persisted
    created_grievance = store.upsert_grievance(grievance_record)

    hook_context = {
        "grievance": {k: v for k, v in created_grievance.items() if k != "embedding"},
        "work_orders": created_work_orders,
        "status": state["status"],
        "trace_id": trace_id,
    }
    run_post_hooks_sync("post_submission", hook_context)
    if state["status"] in {"PROPOSED_RESOLUTION", "AUTO_RESOLVED", "RESOLVED"}:
        run_post_hooks_sync("post_resolution", hook_context)

    return {
        **state,
        "grievance": created_grievance,
        "work_orders": created_work_orders,
        "work_order_id": primary_wo["work_order_id"],
        "trace_id": trace_id,
        "langfuse_trace_url": langfuse_trace_url,
        "trace_spans": spans,
    }
