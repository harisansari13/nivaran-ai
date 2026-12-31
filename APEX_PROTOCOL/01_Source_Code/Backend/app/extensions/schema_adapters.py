"""Schema adapters to normalize extra incoming payload or unseen CSV columns safely."""

from __future__ import annotations

from typing import Any, Dict

_INCOMING_FIELD_ALIASES: Dict[str, str] = {
    "text": "complaint_text",
    "citizen_text": "complaint_text",
    "description": "complaint_text",
    "lang": "original_language",
    "language": "original_language",
    "category_id": "confirmed_category_id",
    "taluka": "confirmed_taluka",
    "district_taluka": "confirmed_taluka",
    "locality": "confirmed_locality",
    "ward": "confirmed_locality",
    "urgency": "confirmed_urgency",
    "summary": "confirmed_summary",
}

_KNOWN_CREATE_FIELDS = {
    "complaint_text",
    "original_language",
    "confirmed_category_id",
    "confirmed_taluka",
    "confirmed_locality",
    "confirmed_urgency",
    "confirmed_summary",
    "simulated_hours_ago",
    "idempotency_key",
}


def adapt_incoming_payload(raw_payload: Dict[str, Any]) -> Dict[str, Any]:
    """Map alternate incoming keys into canonical request fields without dropping unknown extras."""
    if not isinstance(raw_payload, dict):
        return {}

    normalized: Dict[str, Any] = {}
    extra_metadata: Dict[str, Any] = {}

    for key, value in raw_payload.items():
        clean_key = str(key).strip()
        target_key = _INCOMING_FIELD_ALIASES.get(clean_key, clean_key)
        if target_key in _KNOWN_CREATE_FIELDS:
            if target_key not in normalized or normalized[target_key] in (None, ""):
                normalized[target_key] = value
        else:
            extra_metadata[clean_key] = value

    if extra_metadata:
        normalized["extra_metadata"] = extra_metadata
    return normalized


def adapt_csv_row(row: Dict[str, Any], known_columns: OptionalSet = None) -> Dict[str, Any]:
    """Normalize BOM/whitespace on CSV row keys and isolate unexpected columns under extra_metadata."""
    if not isinstance(row, dict):
        return {}

    normalized: Dict[str, Any] = {}
    extra_metadata: Dict[str, Any] = {}

    for raw_k, val in row.items():
        clean_k = str(raw_k).lstrip("\ufeff").strip()
        clean_v = val.strip() if isinstance(val, str) else val
        if known_columns and clean_k not in known_columns:
            extra_metadata[clean_k] = clean_v
        else:
            normalized[clean_k] = clean_v

    if extra_metadata:
        normalized["extra_metadata"] = extra_metadata
    return normalized


OptionalSet = Any
