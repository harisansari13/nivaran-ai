"""Modular extension registries for NivaranAI (policy rules, post-hooks, schema adapters)."""

from app.extensions.policy_rules import (
    clear_policy_rules,
    evaluate_policy_rules,
    get_registered_policy_rules,
    register_policy_rule,
)
from app.extensions.post_hooks import (
    clear_post_hooks,
    get_registered_post_hooks,
    register_post_hook,
    run_post_hooks,
    run_post_hooks_sync,
)
from app.extensions.schema_adapters import (
    adapt_csv_row,
    adapt_incoming_payload,
)

__all__ = [
    "adapt_csv_row",
    "adapt_incoming_payload",
    "clear_policy_rules",
    "clear_post_hooks",
    "evaluate_policy_rules",
    "get_registered_policy_rules",
    "get_registered_post_hooks",
    "register_policy_rule",
    "register_post_hook",
    "run_post_hooks",
    "run_post_hooks_sync",
]
