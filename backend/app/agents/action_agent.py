"""Node 5 — Autonomous Action, Mock Work-Orders, Escalations & Audit Logs."""

import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from app.database import DataStore
from app.utils import TraceRecorder, mask_pii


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
    """Insert an immutable, PII-safe audit entry into audit_logs."""
    return store.insert_audit_log(
        {
            "grievance_id": grievance_id,
            "actor": actor,
            "model_or_agent": model_or_agent,
            "confidence": round(float(confidence), 3) if confidence is not None else None,
            "tool_or_action": tool_or_action,
            "policy_rule_applied": policy_rule_applied,
            "reasoning": mask_pii(reasoning),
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
        "sla_alert_reason": state["sla_alert_reason"],
        "langfuse_trace_url": tracer.langfuse_trace_url,
        "resolution_text": state.get("resolution_text"),
        "embedding": state.get("embedding"),
        "submission_date": sub_val,
    }

    already_persisted = bool(state.get("already_persisted"))
    if not already_persisted:
        # Ensure parent grievance row exists for work_orders FK, keeping status non-terminal until traces/logs finish
        pre_record = dict(grievance_record)
        pre_record["status"] = "PROCESSING"
        store.upsert_grievance(pre_record)

    # Dispatch primary mock work-order
    primary_action = "AUTO_DISPATCH" if state["status"] == "AUTO_RESOLVED" else "HUMAN_REVIEW_DISPATCH"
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

    return {
        **state,
        "grievance": created_grievance,
        "work_orders": created_work_orders,
        "work_order_id": primary_wo["work_order_id"],
        "trace_id": trace_id,
        "langfuse_trace_url": langfuse_trace_url,
        "trace_spans": spans,
    }
