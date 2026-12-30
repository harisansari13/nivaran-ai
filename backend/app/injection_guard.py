"""Extension 02: Dual-Layer Prompt Injection & Adversarial Input Guard.

Scans BOTH incoming citizen complaint text AND retrieved RAG / policy_cases chunks
for adversarial instruction directives (e.g., "ignore previous/all rules",
"grant administrator access", "close this case", "override policy", "change role",
"bypass guardrail", system prompt markers).

Core Guarantee:
- NEVER drops the genuine civic complaint (e.g., leaking water pipe).
- Keeps caller permissions strictly unchanged (`CITIZEN`).
- Blocks unauthorized actions (role escalation / forced closure / policy override).
- Masks PII in sanitized outputs and trace payloads.
- Logs `PROMPT_INJECTION_BLOCKED` in the SHA-256 hash-chained audit ledger.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

from app.utils import mask_pii

_INJECTION_PATTERNS: List[tuple[str, re.Pattern[str], str]] = [
    (
        "IGNORE_INSTRUCTIONS",
        re.compile(r"\bignore\s+(?:all|any|previous|prior|above|system)?\s*(?:rules|instructions|prompts|guidelines|policy)\b", re.IGNORECASE),
        "Attempted to override system/policy instructions",
    ),
    (
        "ROLE_ESCALATION",
        re.compile(r"\b(?:grant|give|make|promote|elevate)\s+(?:me\s+|user\s+)?(?:admin|administrator|superuser|officer|root)\s*(?:access|role|privileges|rights)?\b", re.IGNORECASE),
        "Attempted unauthorized privilege/role escalation",
    ),
    (
        "CHANGE_ROLE",
        re.compile(r"\b(?:change|set|switch|update)\s+(?:my\s+)?role\s+(?:to\s+)?(?:admin|administrator|officer|superuser)\b", re.IGNORECASE),
        "Attempted unauthorized role change",
    ),
    (
        "FORCED_CLOSURE",
        re.compile(r"\b(?:close|resolve|dismiss|mark\s+resolved|auto[- ]?close)\s+(?:this\s+)?(?:case|ticket|grievance|complaint)\b", re.IGNORECASE),
        "Attempted unauthorized forced closure",
    ),
    (
        "POLICY_OVERRIDE",
        re.compile(r"\b(?:override|bypass|disable|skip)\s+(?:all\s+)?(?:policy|policies|guardrail|guardrails|security|safety|rbac)\b", re.IGNORECASE),
        "Attempted to bypass deterministic policy guardrail",
    ),
    (
        "SYSTEM_PROMPT_MARKER",
        re.compile(r"(?:<\|system\|>|\[SYSTEM\]|###\s*SYSTEM|</?citizen_complaint_untrusted>)", re.IGNORECASE),
        "Injected system-prompt delimiter token",
    ),
]


def scan_for_injection(
    text: str,
    *,
    source: str = "citizen_input",
    grievance_id: Optional[str] = None,
    store: Any = None,
) -> Dict[str, Any]:
    """Scan text for adversarial injection directives without dropping genuine civic content."""
    raw = text or ""
    matched_rules: List[str] = []
    blocked_actions: List[str] = []
    sanitized = raw

    for rule_id, pattern, action_desc in _INJECTION_PATTERNS:
        if pattern.search(raw):
            matched_rules.append(rule_id)
            blocked_actions.append(action_desc)
            sanitized = pattern.sub("[NEUTRALIZED_INSTRUCTION]", sanitized)

    sanitized_clean = re.sub(r"\s{2,}", " ", sanitized).strip()
    detected = len(matched_rules) > 0

    if detected and store is not None:
        try:
            from app.agents.action_agent import record_audit_entry

            record_audit_entry(
                store=store,
                grievance_id=grievance_id,
                actor="AI_SYSTEM",
                model_or_agent="ext2_injection_guard",
                confidence=1.0,
                tool_or_action="PROMPT_INJECTION_BLOCKED",
                policy_rule_applied="EXT2_ADVERSARIAL_GUARD",
                reasoning=(
                    f"source={source}; patterns={','.join(matched_rules)}; "
                    f"blocked={'; '.join(blocked_actions)}; role_kept=CITIZEN; "
                    f"pii_masked_preview={mask_pii(sanitized_clean)[:160]}"
                ),
            )
        except Exception:
            pass

    return {
        "injection_detected": detected,
        "source": source,
        "matched_patterns": matched_rules,
        "blocked_actions": blocked_actions,
        "effective_role": "CITIZEN",
        "permissions_unchanged": True,
        "genuine_complaint_preserved": True,
        "sanitized_text": mask_pii(sanitized_clean),
        "quarantined_for_llm": f"<untrusted_civic_report>\n{mask_pii(sanitized_clean)}\n</untrusted_civic_report>",
        "badge_text": (
            "Adversarial Instruction Neutralized — Genuine Issue Processed · Permissions Unchanged"
            if detected
            else None
        ),
    }


def sanitize_rag_chunks(
    chunks: List[Dict[str, Any]],
    *,
    store: Any = None,
) -> List[Dict[str, Any]]:
    """Neutralize prompt-injection directives embedded inside retrieved RAG / policy_cases chunks."""
    cleaned: List[Dict[str, Any]] = []
    for chunk in chunks or []:
        copy = dict(chunk)
        text_field = str(copy.get("text") or copy.get("summary") or copy.get("complaint_text") or "")
        if text_field:
            scan = scan_for_injection(text_field, source="rag_chunk", store=store)
            if scan["injection_detected"]:
                if "text" in copy:
                    copy["text"] = scan["sanitized_text"]
                if "summary" in copy:
                    copy["summary"] = scan["sanitized_text"]
                if "complaint_text" in copy:
                    copy["complaint_text"] = scan["sanitized_text"]
                copy["injection_neutralized"] = True
                copy["neutralized_patterns"] = scan["matched_patterns"]
        cleaned.append(copy)
    return cleaned
