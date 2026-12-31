"""Stateful 5-node LangGraph pipeline with Langfuse trace & span observability."""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, TypedDict

from langgraph.graph import END, START, StateGraph

from app.agents.action_agent import action_node
from app.agents.intake import intake_node
from app.agents.policy_gate import policy_gate_node
from app.agents.rag_cluster import rag_cluster_node
from app.agents.sla_predictor import sla_predictor_node
from app.database import DataStore
from app.utils import TraceRecorder


class GrievanceGraphState(TypedDict, total=False):
    grievance_id: str
    complaint_text: str
    original_language: str
    audio_bytes: Optional[bytes]
    audio_mime_type: Optional[str]
    confirmed_category_id: Optional[str]
    confirmed_taluka: Optional[str]
    confirmed_locality: Optional[str]
    confirmed_urgency: Optional[str]
    confirmed_summary: Optional[str]
    submission_date: datetime
    ai_predicted_category: Optional[str]
    ai_predicted_department: Optional[str]
    ai_predicted_priority: Optional[str]
    detected_language: Optional[str]
    human_overridden: bool
    override_fields: List[str]
    override_source: Optional[str]
    fallback_used: bool

    # Node 1: intake_node
    ai_summary: str
    sentiment: str
    category_id: str
    category: str
    subcategory: str
    broad_location_taluka: str
    broad_location_locality: str
    urgency: str
    missing_details: List[str]
    ai_confidence: float
    extractor_engine: str

    # Node 2: rag_cluster_node
    embedding: List[float]
    retrieved_case_ids: List[str]
    retrieved_cases_preview: List[Dict[str, Any]]
    incident_id: str
    duplicate_candidates: List[Dict[str, Any]]
    matched_existing_cluster: bool

    # Node 3: policy_gate_node
    department_id: str
    department_name: str
    assigned_officer: str
    sla_days: int
    sensitive: bool
    identity_hiding: bool
    auto_resolution_allowed: bool
    priority_score: float
    requires_human_review: bool
    status: str
    policy_gate_reason: str
    resolution_text: Optional[str]

    # Node 4: sla_predictor_node
    due_date: datetime
    predicted_duration_days: float
    sla_breach_risk: bool
    escalation_level: int
    sla_alert_reason: str

    # Node 5: action_node
    already_persisted: bool
    grievance: Dict[str, Any]
    work_orders: List[Dict[str, Any]]
    work_order_id: Optional[str]
    trace_id: str
    langfuse_trace_url: str
    trace_spans: List[Dict[str, Any]]


def run_grievance_pipeline(payload: Dict[str, Any], store: DataStore) -> GrievanceGraphState:
    """Compile and execute the 5-node LangGraph workflow with Langfuse tracing."""
    tracer = TraceRecorder(grievance_id=payload["grievance_id"])

    workflow = StateGraph(GrievanceGraphState)
    workflow.add_node("intake_node", lambda s: intake_node(s, store, tracer))
    workflow.add_node("rag_cluster_node", lambda s: rag_cluster_node(s, store, tracer))
    workflow.add_node("policy_gate_node", lambda s: policy_gate_node(s, store, tracer))
    workflow.add_node("sla_predictor_node", lambda s: sla_predictor_node(s, store, tracer))
    workflow.add_node("action_node", lambda s: action_node(s, store, tracer))

    workflow.add_edge(START, "intake_node")
    workflow.add_edge("intake_node", "rag_cluster_node")
    workflow.add_edge("rag_cluster_node", "policy_gate_node")
    workflow.add_edge("policy_gate_node", "sla_predictor_node")
    workflow.add_edge("sla_predictor_node", "action_node")
    workflow.add_edge("action_node", END)

    compiled = workflow.compile()

    initial_state: GrievanceGraphState = {
        "grievance_id": payload["grievance_id"],
        "complaint_text": payload.get("complaint_text", ""),
        "original_language": payload.get("original_language", "auto"),
        "audio_bytes": payload.get("audio_bytes"),
        "audio_mime_type": payload.get("audio_mime_type"),
        "confirmed_category_id": payload.get("confirmed_category_id"),
        "confirmed_taluka": payload.get("confirmed_taluka"),
        "confirmed_locality": payload.get("confirmed_locality"),
        "confirmed_urgency": payload.get("confirmed_urgency"),
        "confirmed_summary": payload.get("confirmed_summary"),
        "submission_date": payload.get("submission_date") or datetime.now(timezone.utc),
        "already_persisted": bool(payload.get("already_persisted", False)),
        "ai_predicted_category": payload.get("ai_predicted_category"),
        "ai_predicted_department": payload.get("ai_predicted_department"),
        "ai_predicted_priority": payload.get("ai_predicted_priority"),
        "detected_language": payload.get("detected_language"),
    }

    callbacks = tracer.get_langchain_callbacks()
    invoke_config = {"callbacks": callbacks} if callbacks else {}
    return compiled.invoke(initial_state, config=invoke_config)
