"""Extensible deterministic policy rule registry evaluated inside policy_gate_node."""

from __future__ import annotations

import logging
from typing import Any, Callable, Dict, List, Optional, Tuple

logger = logging.getLogger("nivaran.extensions.policy_rules")

PolicyRuleFn = Callable[[Dict[str, Any], Dict[str, Any]], Optional[Dict[str, Any]]]

_POLICY_RULES: List[Tuple[str, PolicyRuleFn]] = []


def register_policy_rule(name: Optional[Any] = None):
    """Register a deterministic policy guardrail function (usable as decorator or direct call).

    Rule functions receive `(state, category_row)` and may return `None` or a dict:
        {
            "force_human_review": True,
            "reason": "Human-readable explanation",
            "rule_id": "CUSTOM_RULE_ID",
        }
    Extension rules can add review escalations/reasons; they never weaken core sensitive guardrails.
    """

    def _decorator(fn: PolicyRuleFn) -> PolicyRuleFn:
        rule_name = name if isinstance(name, str) and name.strip() else fn.__name__
        _POLICY_RULES.append((rule_name, fn))
        return fn

    if callable(name):
        fn = name
        _POLICY_RULES.append((fn.__name__, fn))
        return fn
    return _decorator


def get_registered_policy_rules() -> List[Tuple[str, PolicyRuleFn]]:
    """Return a snapshot of registered custom policy rules."""
    return list(_POLICY_RULES)


def clear_policy_rules() -> None:
    """Remove all registered custom policy rules (useful for test isolation)."""
    _POLICY_RULES.clear()


def evaluate_policy_rules(
    state: Dict[str, Any], category_row: Dict[str, Any]
) -> Dict[str, Any]:
    """Evaluate all registered custom policy rules safely without crashing the pipeline."""
    force_human_review = False
    reasons: List[str] = []
    triggered_rules: List[str] = []

    for rule_name, fn in list(_POLICY_RULES):
        try:
            outcome = fn(state, category_row)
        except Exception as exc:
            logger.warning("Custom policy rule '%s' raised and was skipped: %s", rule_name, exc)
            continue

        if not isinstance(outcome, dict):
            continue

        if outcome.get("force_human_review"):
            force_human_review = True
            rule_id = str(outcome.get("rule_id") or rule_name).strip()
            triggered_rules.append(rule_id)
            reason = str(outcome.get("reason") or f"Custom policy rule '{rule_id}' requested human review.").strip()
            if reason:
                reasons.append(reason)

    return {
        "force_human_review": force_human_review,
        "reasons": reasons,
        "triggered_rules": triggered_rules,
    }
