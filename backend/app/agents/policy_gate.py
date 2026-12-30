"""Node 3 — Deterministic Policy Gatekeeper (Category Master + Hard-Coded Safety Guardrail)."""

import time
from typing import Any, Dict, List

from app.config import get_settings
from app.database import DataStore
from app.extensions.policy_rules import evaluate_policy_rules
from app.fallback_classifier import detect_sensitive_content
from app.utils import TraceRecorder, mask_pii

settings = get_settings()

PRIORITY_WEIGHTS: Dict[str, float] = {
    "Low": 2.5,
    "Medium": 5.0,
    "High": 7.5,
    "Critical": 9.5,
}


def compute_holistic_priority_score(
    urgency: str,
    default_priority: str,
    sensitive: bool,
    sla_days: int,
    sentiment: str,
) -> float:
    """Compute holistic priority_score (1.0-10.0) from urgency, default_priority, and severity/impact."""
    u_score = PRIORITY_WEIGHTS.get(urgency, 5.0)
    d_score = PRIORITY_WEIGHTS.get(default_priority, 5.0)
    base = 0.55 * u_score + 0.45 * d_score

    # Severity / impact adjustments (never raw duplicate count alone)
    if sensitive:
        base += 1.0
    if sla_days <= 2:
        base += 0.6
    if sentiment == "Distressed":
        base += 0.5

    return round(max(1.0, min(10.0, base)), 2)


def _generate_grounded_resolution(
    cat_row: Dict[str, Any],
    dept_name: str,
    taluka: str,
    locality: str,
    precedents: List[Dict[str, Any]],
) -> str:
    """Generate a factual auto-resolution summary grounded in retrieved precedents."""
    precedent_notes = [
        f"{p['grievance_id']}: {p['resolution_text']}"
        for p in precedents
        if p.get("resolution_text")
    ][:2]
    precedent_clause = (
        f" Grounded in historical precedent(s): {' | '.join(precedent_notes)}"
        if precedent_notes
        else ""
    )
    return (
        f"Auto-routed & standard SOP triggered for {cat_row['category']} "
        f"({cat_row.get('subcategory', '')}) in {locality}, {taluka} via {dept_name} "
        f"(assignee: {cat_row.get('default_assignee', '')}, demo SLA: {cat_row['sla_days']}d)."
        f"{precedent_clause}"
    )


def policy_gate_node(
    state: Dict[str, Any], store: DataStore, tracer: TraceRecorder
) -> Dict[str, Any]:
    """LangGraph Node 3 — Deterministic Policy Gatekeeper."""
    started = time.perf_counter()

    cat_row = store.get_category(state["category_id"])
    if not cat_row:
        raise ValueError(
            f"Unknown category_id '{state['category_id']}' in grievance_category_master."
        )

    dept_id = cat_row["responsible_department_id"]
    dept_row = store.get_department(dept_id)
    department_name = dept_row["department_name"] if dept_row else dept_id

    sla_days = int(cat_row["sla_days"])
    cat_sensitive = bool(cat_row["sensitive"])
    cat_identity_hiding = bool(cat_row["identity_hiding"])
    auto_resolution_allowed = bool(cat_row["auto_resolution_allowed"])
    default_priority = cat_row.get("default_priority", "Medium")
    default_assignee = cat_row.get("default_assignee", "Department Nodal Officer")
    confidence = float(state.get("ai_confidence", 0.0))
    fallback_used = bool(state.get("fallback_used", False))

    text_sensitive, text_sensitive_hits = detect_sensitive_content(
        f"{state.get('complaint_text', '')} {state.get('ai_summary', '')}"
    )
    ai_uncertain = fallback_used or (confidence < settings.confidence_review_threshold)
    # Fail-safe classification:
    # Sensitive if Category Master says so OR multilingual text contains sensitive cues
    # OR AI is uncertain / failed back to deterministic mode.
    sensitive = cat_sensitive or text_sensitive or ai_uncertain
    identity_hiding = cat_identity_hiding or text_sensitive

    priority_score = compute_holistic_priority_score(
        urgency=state.get("urgency", "Medium"),
        default_priority=default_priority,
        sensitive=sensitive,
        sla_days=sla_days,
        sentiment=state.get("sentiment", "Concerned"),
    )

    # Hard-coded Python safety guardrail:
    # - NEVER auto-reject a grievance or assign legal liability.
    # - If sensitive OR not auto_resolution_allowed OR fallback_used OR confidence < 0.85 -> HUMAN_REVIEW.
    reasons: List[str] = []
    if sensitive or (not auto_resolution_allowed) or fallback_used or (confidence < settings.confidence_review_threshold):
        requires_human_review = True
        status = "HUMAN_REVIEW"
        resolution_text = None

        if cat_sensitive:
            reasons.append(
                f"Guardrail triggered: {cat_row['category_id']} has sensitive=true in Category Master; auto-closure prohibited."
            )
        if text_sensitive:
            reasons.append(
                f"Sensitive content detected in complaint text ({', '.join(text_sensitive_hits)}); marked Sensitive and PII-masked."
            )
        if ai_uncertain and not cat_sensitive and not text_sensitive:
            reasons.append(
                "AI classification uncertain or fallback active; marked Sensitive for mandatory human review."
            )
        if not auto_resolution_allowed:
            reasons.append(
                f"Policy Master sets auto_resolution_allowed=false for {cat_row['category_id']}."
            )
        if fallback_used:
            reasons.append(
                "Deterministic keyword fallback classifier active (REVIEW_REQUIRED); officer verification required."
            )
        if confidence < settings.confidence_review_threshold:
            reasons.append(
                f"AI confidence ({confidence:.3f}) < review threshold ({settings.confidence_review_threshold:.2f})."
            )
    else:
        requires_human_review = False
        status = "PROPOSED_RESOLUTION"
        reasons.append(
            f"Policy Gate passed: {cat_row['category_id']} is non-sensitive, auto_resolution_allowed=true, "
            f"and confidence {confidence:.3f} >= {settings.confidence_review_threshold:.2f}. "
            f"Routed as PROPOSED_RESOLUTION (AI Proposed Resolution — Awaiting Verification)."
        )
        resolution_text = _generate_grounded_resolution(
            cat_row=cat_row,
            dept_name=department_name,
            taluka=state.get("broad_location_taluka", ""),
            locality=state.get("broad_location_locality", ""),
            precedents=state.get("retrieved_cases_preview") or [],
        )

    if identity_hiding:
        reasons.append(
            "identity_hiding=true: PII & exact locality masked on dashboards (never exposed publicly)."
        )

    ext_outcome = evaluate_policy_rules(state, cat_row)
    if ext_outcome["force_human_review"]:
        requires_human_review = True
        status = "HUMAN_REVIEW"
        resolution_text = None
        reasons.extend(ext_outcome["reasons"])

    policy_gate_reason = " ".join(reasons)

    # Enforce identity masking on complaint_text & locality when identity_hiding is True
    safe_complaint = mask_pii(state["complaint_text"]) if identity_hiding else state["complaint_text"]
    safe_summary = mask_pii(state["ai_summary"])

    tracer.add_span(
        agent_name="policy_gate_node",
        tool_action="deterministic_category_master_guardrail",
        status=status,
        confidence=confidence,
        policy_rule=(
            "GUARDRAIL_SENSITIVE_HUMAN_REVIEW"
            if sensitive
            else "GUARDRAIL_CATEGORY_MASTER_EVAL"
        ),
        input_summary={
            "category_id": cat_row["category_id"],
            "confidence": confidence,
            "urgency": state.get("urgency"),
        },
        output_summary={
            "requires_human_review": requires_human_review,
            "status": status,
            "priority_score": priority_score,
            "sensitive": sensitive,
            "identity_hiding": identity_hiding,
            "sla_days": sla_days,
            "department_id": dept_id,
            "extension_rules_triggered": ext_outcome["triggered_rules"],
        },
        started_at=started,
    )

    return {
        **state,
        "complaint_text": safe_complaint,
        "ai_summary": safe_summary,
        "category": cat_row["category"],
        "subcategory": cat_row.get("subcategory", ""),
        "department_id": dept_id,
        "department_name": department_name,
        "assigned_officer": default_assignee,
        "sla_days": sla_days,
        "sensitive": sensitive,
        "identity_hiding": identity_hiding,
        "auto_resolution_allowed": auto_resolution_allowed,
        "priority_score": priority_score,
        "requires_human_review": requires_human_review,
        "status": status,
        "policy_gate_reason": policy_gate_reason,
        "resolution_text": resolution_text,
    }
