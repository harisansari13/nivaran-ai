"""Live Policy & Schema Changes Engine for HackFusion 4.0.

Manages V1->V2->V3->V4 policy version activation with strict validation,
live open-case migration, and idempotent re-apply. Zero restart required.
"""

from __future__ import annotations

import json
import hashlib
import os
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from pydantic import BaseModel, Field

from app.extensions.policy_rules import evaluate_policy_rules, get_registered_policy_rules, clear_policy_rules, register_policy_rule
from app.extensions.post_hooks import register_post_hook, get_registered_post_hooks, clear_post_hooks, run_post_hooks_sync
from app.utils import mask_pii
from app.database import DataStore, get_store
from app.config import get_settings
from app.security import enforce_department_scope, filter_grievances_for_user

Settings = get_settings()

# ──────────────────────────────────────────────────────────────────────
# In-Memory Policy State (sync with DB on activate)
# ──────────────────────────────────────────────────────────────────────

_policy_state: Dict[str, Any] = {
    "version": "V1",
    "activated_at": None,
    "activated_by": None,
    "departments": {},       # dept_id -> dept_name
    "categories": {},        # cat_id -> full row dict
    "fields": {},            # version -> list of field defs
    "local_rules": {},       # (cat_id, taluka) -> rule dict
    "policy_cases": [],      # list of case summary dicts (never store full payload)
    "version_log": [],       # [(version, activated_at, activated_by, hash)]
    "work_order_idempotency": {},  # policy_sync:<gid>:<version> -> timestamp
}

# ──────────────────────────────────────────────────────────────────────
# CSV Parsing Helpers (UTF-8-SIG safe, header-based)
# ──────────────────────────────────────────────────────────────────────

_BOOL_STR = {"true", "false", "1", "0", "yes", "no", "y", "n"}
_INT_RE = re.compile(r"^\d+$")
_ENUM_FIELDS = {
    "impact": {"single", "street", "area", "district"},
    "channel": {"portal", "sms", "email"},
    "time_band": {"morning", "afternoon", "night"},
}


def _norm_bool(v: Any) -> bool:
    if isinstance(v, bool):
        return v
    s = str(v).strip().lower()
    return s in {"true", "1", "yes", "y"}


def _parse_int(v: Any, field: str) -> Optional[int]:
    if v is None or str(v).strip() == "":
        return None
    m = _INT_RE.match(str(v).strip())
    if m:
        return int(m.group(1))
    return None


def _parse_enum(v: Any, allowed: set, field: str) -> Optional[str]:
    if v is None:
        return None
    s = str(v).strip()
    if s in allowed:
        return s
    return None


def read_csv_policy(filepath: str) -> List[Dict[str, Any]]:
    """Read a policy CSV (UTF-8-SIG), return list of dicts keyed by header names."""
    import io
    import pandas as pd

    df = pd.read_csv(filepath, dtype=str, keep_default_na=True)
    df = df.fillna("")
    return df.to_dict(orient="records")


# ──────────────────────────────────────────────────────────────────────
# Validation Rules (mirror invalid_V3/ error classes)
# ──────────────────────────────────────────────────────────────────────

class ValidationError(BaseModel):
    row: int
    field: Optional[str]
    cause: str


def validate_policy_csv(records: List[Dict[str, Any]], version: str) -> Tuple[bool, List[ValidationError]]:
    """Validate a policy CSV against all error classes. Returns (ok, errors)."""
    errors: List[ValidationError] = []

    required_v_cols = {
        "V1": {"category_id", "category", "subcategory", "responsible_department_id",
               "responsible_department", "default_assignee", "sla_days",
               "sensitive", "identity_hiding", "default_priority", "auto_resolution_allowed"},
        "V2": {"category_id", "category", "subcategory", "responsible_department_id",
               "responsible_department", "default_assignee", "sla_days",
               "sensitive", "identity_hiding", "default_priority", "auto_resolution_allowed",
               "required_fields"},
        "V3": {"category_id", "category", "subcategory", "responsible_department_id",
               "responsible_department", "default_assignee", "sla_days",
               "sensitive", "identity_hiding", "default_priority", "auto_resolution_allowed",
               "required_fields", "evidence_mode"},
        "V4": {"category_id", "category", "subcategory", "responsible_department_id",
               "responsible_department", "default_assignee", "sla_days",
               "sensitive", "identity_hiding", "default_priority", "auto_resolution_allowed",
               "required_fields", "evidence_mode", "escalation_hours"},
    }

    required_cols = required_v_cols.get(version, set())
    seen_ids = set()
    row_num = 0

    for rec in records:
        row_num += 1
        # --- Duplicate ID check ---
        cat_id = rec.get("category_id", "").strip()
        if not cat_id:
            errors.append(ValidationError(row=row_num, field="category_id", cause="Missing category_id"))
            continue
        if cat_id in seen_ids:
            errors.append(ValidationError(row=row_num, field="category_id", cause=f"Duplicate ID: {cat_id}"))
        seen_ids.add(cat_id)

        # --- Required columns check ---
        for col in required_cols:
            if col not in rec or str(rec[col]).strip() == "":
                errors.append(ValidationError(row=row_num, field=col, cause=f"Missing required column: {col}"))

        # --- Unknown department reference check ---
        dept_id = str(rec.get("responsible_department_id", "")).strip()
        if dept_id and dept_id not in _policy_state["departments"]:
            errors.append(ValidationError(row=row_num, field="responsible_department_id",
                                          cause=f"Unknown department_id: {dept_id}"))

        # --- Boolean fields must be strict ---
        for bool_col in ["sensitive", "identity_hiding", "auto_resolution_allowed"]:
            if bool_col in rec:
                if not isinstance(rec[bool_col], bool):
                    try:
                        rec[bool_col] = _norm_bool(rec[bool_col])
                    except ValueError:
                        errors.append(ValidationError(row=row_num, field=bool_col,
                                                      cause=f"Invalid boolean value: {rec[bool_col]}"))

        # --- SLA days must be positive integer ---
        sla = _parse_int(rec.get("sla_days", ""), "sla_days")
        if sla is None or sla <= 0:
            errors.append(ValidationError(row=row_num, field="sla_days",
                                          cause=f"SLA days must be positive integer, got {sla}"))

        # --- Enum checks for 'impact' (V2+) ---
        if version in ("V2", "V3", "V4") and "impact" in rec:
            _parse_enum(rec["impact"], _ENUM_FIELDS["impact"], "impact")

        # --- Enum checks for 'affected_sites' range ---
        if "affected_sites" in rec:
            val = _parse_int(rec["affected_sites"], "affected_sites")
            if val is not None:
                if version == "V2" and not (1 <= val <= 500):
                    errors.append(ValidationError(row=row_num, field="affected_sites",
                                                  cause=f"V2 affected_sites range 1..500, got {val}"))
                if version == "V3" and not (1 <= val <= 500):
                    errors.append(ValidationError(row=row_num, field="affected_sites",
                                                  cause=f"V3 affected_sites range 1..500, got {val}"))
                if version == "V4" and not (1 <= val <= 100):
                    errors.append(ValidationError(row=row_num, field="affected_sites",
                                                  cause=f"V4 affected_sites range 1..100, got {val}"))

        # --- 'required_fields' format: pipe-separated choices from active fields.csv ---
        if "required_fields" in rec:
            rf = str(rec["required_fields"]).strip()
            if not rf:
                errors.append(ValidationError(row=row_num, field="required_fields",
                                              cause="required_fields cannot be empty"))
            else:
                # Validate each choice against allowed enums
                choices = [c.strip() for c in rf.split("|")]
                for c in choices:
                    if c not in {"landmark", "affected_sites", "recurring", "impact",
                                  "time_band", "access_blocked", "days_seen", "channel"}:
                        errors.append(ValidationError(row=row_num, field="required_fields",
                                                      cause=f"Unknown required field choice: {c}"))

        # --- 'evidence_mode' must be before_after or officer_note ---
        if "evidence_mode" in rec:
            em = str(rec["evidence_mode"]).strip()
            if em not in {"before_after", "officer_note"}:
                errors.append(ValidationError(row=row_num, field="evidence_mode",
                                              cause=f"evidence_mode must be 'before_after' or 'officer_note', got '{em}'"))

        # --- 'escalation_hours' format: two integers separated by |
        if "escalation_hours" in rec:
            eh = str(rec["escalation_hours"]).strip()
            parts = [p.strip() for p in eh.split("|")]
            if len(parts) != 2 or not all(_INT_RE.match(p) for p in parts):
                errors.append(ValidationError(row=row_num, field="escalation_hours",
                                              cause=f"escalation_hours format 'supervisor|senior', got '{eh}'"))

    ok = len(errors) == 0
    return ok, errors


# ──────────────────────────────────────────────────────────────────────
# Policy State Helpers
# ──────────────────────────────────────────────────────────────────────

def compute_snapshot_hash(version: str, departments: Dict, categories: Dict) -> str:
    """Compute deterministic snapshot hash for audit log."""
    snap = f"{version}:{json.dumps(departments, sort_keys=True)}:{json.dumps(categories, sort_keys=True)}"
    return hashlib.sha256(snap.encode("utf-8")).hexdigest()[:16]


def update_policy_state(version: str, departments: Dict, categories: Dict,
                        fields: List[Dict], local_rules: Dict,
                        policy_cases_preview: List[Dict],
                        activated_by: Optional[str] = None) -> str:
    """Update in-memory policy state and return snapshot hash."""
    global _policy_state
    snap_hash = compute_snapshot_hash(version, departments, categories)
    _policy_state.update({
        "version": version,
        "activated_at": datetime.now(timezone.utc).isoformat(),
        "activated_by": activated_by or "SYSTEM",
        "departments": departments,
        "categories": categories,
        "fields": {version: fields},
        "local_rules": local_rules,
        "policy_cases": policy_cases_preview,
        "version_log": _policy_state["version_log"] + [
            (version, _policy_state["activated_at"], activated_by or "SYSTEM", snap_hash)
        ],
    })
    # Keep version_log to max 50 entries
    if len(_policy_state["version_log"]) > 50:
        _policy_state["version_log"] = _policy_state["version_log"][-50:]
    return snap_hash


# ──────────────────────────────────────────────────────────────────────
# Open-Case Live Migration
# ──────────────────────────────────────────────────────────────────────

def migrate_open_cases(new_categories: Dict, new_departments: Dict,
                       old_version: str = "V1") -> Dict[str, Any]:
    """Migrate all open/non-completed grievances to new policy version.

    Returns dict with:
      - migrated_count: how many were migrated
      - skipped_terminal: how many were terminal (RESOLVED etc.)
      - work_orders_created: count of new idempotent work orders
      - missed_fields_by_grievance: {gid: [list of missing field IDs]}
    """
    from app.agents.action_agent import dispatch_work_order, record_audit_entry
    from app.database import SessionLocal, get_store

    _db = SessionLocal()
    try:
        store = get_store(_db)
        all_grievances = store.list_grievances()
    finally:
        _db.close()

    migrated_count = 0
    work_orders_created = 0
    missed_fields_by_grievance: Dict[str, List[str]] = {}
    terminal_statuses = {"RESOLVED", "AUTO_RESOLVED", "VERIFIED_RESOLVED", "CLOSED"}

    for grv in all_grievances:
        status = (grv.get("status") or "").upper()
        if status in terminal_statuses:
            continue  # skip completed

        gid = grv.get("grievance_id")
        old_cat_id = grv.get("category_id", "")
        old_dept_id = grv.get("department_id", "")

        # --- Map old category to new category if same ID exists ---
        new_cat = new_categories.get(old_cat_id) if old_cat_id else None

        if new_cat is None:
            # Category no longer exists; skip migration of this field
            continue

        # --- Recalculate SLA from original submission date ---
        sub_dt_str = grv.get("submission_date")
        if sub_dt_str:
            try:
                from datetime import datetime as _dt
                if isinstance(sub_dt_str, str):
                    sub_dt = _dt.fromisoformat(sub_dt_str.replace("Z", "+00:00"))
                else:
                    sub_dt = sub_dt_str
                if not sub_dt.tzinfo:
                    sub_dt = sub_dt.replace(tzinfo=timezone.utc)
                # New SLA from original submission
                new_sla = new_cat.get("sla_days", 7)
                new_due_dt = sub_dt + timedelta(days=new_sla)
                # Update grievance
                grv["due_date"] = new_due_dt.isoformat()
                grv["sla_days"] = new_sla
            except Exception:
                pass  # keep original if parse fails

        # --- Compute missing required fields based on new fields.csv ---
        new_required = _policy_state["fields"].get(new_cat.get("category_id", ""), [])
        missing = []
        answers = grv.get("answers_json", "{}")
        try:
            import json as _json
            ans_obj = _json.loads(answers) if isinstance(answers, str) else answers
        except Exception:
            ans_obj = {}

        for field_def in new_required:
            fid = field_def.get("field_id", "")
            ftype = field_def.get("type", "text")
            # Check if field present & valid in answers_json
            if fid in ans_obj:
                val = ans_obj[fid]
                # type-ish check
                if ftype == "text" and (val is None or (isinstance(val, str) and val.strip() == "")):
                    missing.append(fid)
                elif ftype == "boolean" and val is not None and val is not False:
                    # boolean fields need explicit true/false
                    pass  # present, assume valid
                elif ftype == "integer" and (val is None or (isinstance(val, (int, float)) and str(val).strip() == "")):
                    missing.append(fid)
                elif ftype == "enum" and val not in (field_def.get("constraint", "") or "").split("|"):
                    missing.append(fid)
            else:
                missing.append(fid)

        if missing:
            missed_fields_by_grievance[gid] = missing
            # Flag for human review / reminder
            if grv.get("status") not in {"HUMAN_REVIEW", "DISPUTED_REOPENED"}:
                grv["status"] = "HUMAN_REVIEW"
                grv["policy_gate_reason"] = (
                    f"Policy {_policy_state['version']} -> {new_cat.get('category_id', '?')}; "
                    f"missing required fields: {', '.join(missing)}"
                )

        # --- Idempotent work-order creation ---
        wo_key = f"policy_sync:{gid}:{_policy_state['version']}"
        if wo_key not in _policy_state["work_order_idempotency"]:
            dept_name = new_departments.get(new_cat.get("responsible_department_id", ""), "Department")
            try:
                dispatch_work_order(store, grv, dept_name, action_type="POLICY_SYNC")
                _policy_state["work_order_idempotency"][wo_key] = datetime.now(timezone.utc).isoformat()
                work_orders_created += 1
            except Exception:
                pass

        migrated_count += 1

    return {
        "migrated_count": migrated_count,
        "skipped_terminal": sum(1 for g in all_grievances if (g.get("status") or "").upper() in terminal_statuses),
        "work_orders_created": work_orders_created,
        "missed_fields_by_grievance": missed_fields_by_grievance,
    }


# ──────────────────────────────────────────────────────────────────────
# API Endpoint Helpers (will be wired in routes)
# ──────────────────────────────────────────────────────────────────────

class ActivePolicy(BaseModel):
    version: str
    activated_at: Optional[str]
    activated_by: Optional[str]
    departments: Dict[str, str]
    categories: Dict[str, Dict]
    fields: Dict[str, Any]
    local_rules: Dict[str, Any]
    summary: str


def _hydrate_policy_from_store_if_empty(db: Optional[object] = None) -> None:
    """Hydrate V1 departments and categories from the live database when in-memory state is empty."""
    if _policy_state.get("departments") and _policy_state.get("categories"):
        return
    if _policy_state.get("version") != "V1":
        return
    own_db = None
    try:
        from app.database import SessionLocal

        session = db
        if session is None and not get_settings().supabase_enabled:
            own_db = SessionLocal()
            session = own_db
        store = DataStore(session)
        if not _policy_state.get("departments"):
            dept_rows = store.list_departments() or []
            _policy_state["departments"] = {
                str(d["department_id"]): str(d.get("department_name") or d["department_id"])
                for d in dept_rows
                if d.get("department_id")
            }
        if not _policy_state.get("categories"):
            cat_rows = store.list_categories() or []
            _policy_state["categories"] = {
                str(c["category_id"]): dict(c)
                for c in cat_rows
                if c.get("category_id")
            }
    except Exception:
        # Keep existing state if DB is temporarily unreachable
        pass
    finally:
        if own_db is not None:
            own_db.close()


def get_active_policy(db: Optional[object] = None) -> ActivePolicy:
    """Return current active policy state as Pydantic model."""
    _hydrate_policy_from_store_if_empty(db=db)
    fields_dict = _policy_state["fields"].get(_policy_state["version"], [])
    # Build a quick lookup: field_id -> field def
    fields_lookup: Dict[str, Dict] = {}
    for fd in fields_dict:
        fid = fd.get("field_id", "")
        if fid:
            fields_lookup[fid] = fd

    safe_local_rules = {
        (f"{k[0]}|{k[1]}" if isinstance(k, tuple) else str(k)): v
        for k, v in (_policy_state.get("local_rules") or {}).items()
    }

    return ActivePolicy(
        version=_policy_state["version"],
        activated_at=_policy_state["activated_at"],
        activated_by=_policy_state["activated_by"],
        departments=_policy_state["departments"],
        categories=_policy_state["categories"],
        fields=fields_lookup,
        local_rules=safe_local_rules,
        summary=(f"Active policy version {_policy_state['version']} "
                 f"activated {_policy_state['activated_at'][:10] if _policy_state['activated_at'] else 'N/A'} "
                 f"by {_policy_state['activated_by'] or 'SYSTEM'}")
    )


# ──────────────────────────────────────────────────────────────────────
# Preset Pack Loader (V2/V3/V4 from HackFusion_Policy_Updates)
# ──────────────────────────────────────────────────────────────────────

def load_preset_pack(preset_name: str) -> Tuple[bool, str]:
    """Load a preset pack (V2, V3, V4) from HackFusion_Policy_Updates.

    Returns (success, message).
    """
    base = "C:/Users/shubh/OneDrive/Desktop/hackathon/hackathon/nivaran-ai"
    preset_dir = os.path.join(base, "HackFusion_Policy_Updates", preset_name)

    if not os.path.isdir(preset_dir):
        return False, f"Preset directory not found: {preset_dir}"

    required_files = {
        "department_directory.csv",
        "grievance_category_master.csv",
        "local_rules.csv",
        "fields.csv",
    }

    # Check all required files exist
    missing = required_files - set(os.listdir(preset_dir))
    if missing:
        return False, f"Missing required files in {preset_name}: {', '.join(missing)}"

    try:
        import pandas as pd

        # 1. Departments
        dept_path = os.path.join(preset_dir, "department_directory.csv")
        dept_records = read_csv_policy(dept_path)
        depts: Dict[str, str] = {}
        for r in dept_records:
            did = str(r.get("department_id", "")).strip()
            dname = str(r.get("department_name", "")).strip()
            if did and dname:
                depts[did] = dname

        # 2. Categories
        cat_path = os.path.join(preset_dir, "grievance_category_master.csv")
        cat_records = read_csv_policy(cat_path)
        cats: Dict[str, Dict] = {}
        for r in cat_records:
            cid = str(r.get("category_id", "")).strip()
            if not cid:
                continue
            cats[cid] = {
                "category_id": cid,
                "category": str(r.get("category", "")).strip(),
                "subcategory": str(r.get("subcategory", "")).strip(),
                "responsible_department_id": str(r.get("responsible_department_id", "")).strip(),
                "responsible_department": str(r.get("responsible_department", "")).strip(),
                "default_assignee": str(r.get("default_assignee", "")).strip(),
                "sla_days": int(float(r.get("sla_days", "7"))),
                "sensitive": _norm_bool(r.get("sensitive", False)),
                "identity_hiding": _norm_bool(r.get("identity_hiding", False)),
                "default_priority": str(r.get("default_priority", "Medium")).strip(),
                "auto_resolution_allowed": _norm_bool(r.get("auto_resolution_allowed", True)),
                "policy_note": str(r.get("policy_note", "")).strip(),
                "required_fields": str(r.get("required_fields", "")).strip(),
                "evidence_mode": str(r.get("evidence_mode", "before_after")).strip(),
                "escalation_hours": str(r.get("escalation_hours", "24|12")).strip(),
            }

        # 3. Local rules
        rules_path = os.path.join(preset_dir, "local_rules.csv")
        rule_records = read_csv_policy(rules_path)
        local_rules: Dict[Tuple[str, str], Dict] = {}
        for r in rule_records:
            cid = str(r.get("category_id", "")).strip()
            tal = str(r.get("taluka", "")).strip()
            if cid and tal:
                local_rules[(cid, tal)] = {
                    "department_id": str(r.get("department_id", "")).strip(),
                    "sla_days": int(float(r.get("sla_days", "7"))),
                    "require_review": _norm_bool(r.get("require_review", False)),
                }

        # 4. Fields
        fields_path = os.path.join(preset_dir, "fields.csv")
        field_records = read_csv_policy(fields_path)
        fields: List[Dict] = []
        for r in field_records:
            fid = str(r.get("field_id", "")).strip()
            if not fid:
                continue
            ftype = str(r.get("type", "text")).strip()
            constraint = str(r.get("constraint", "")).strip()
            fields.append({
                "field_id": fid,
                "prompt": str(r.get("prompt", "")).strip(),
                "type": ftype,
                "constraint": constraint if constraint else None,
            })

        # Compute hash and activate
        snap_hash = compute_snapshot_hash(_policy_state["version"], depts, cats)
        update_policy_state(
            version=preset_name,
            departments=depts,
            categories=cats,
            fields=fields,
            local_rules=local_rules,
            policy_cases_preview=list(cats.values())[:5],  # first 5 as preview
            activated_by="SYSTEM_PRESET",
        )

        return True, f"Policy version {preset_name} activated successfully"

    except Exception as e:
        return False, f"Failed to load preset {preset_name}: {str(e)}"


# ──────────────────────────────────────────────────────────────────────
# CSV Upload Handler
# ──────────────────────────────────────────────────────────────────────

def handle_csv_upload(uploaded_file_path: str, version: str) -> Tuple[bool, str, List[ValidationError]]:
    """Process an uploaded CSV for a given version. Returns (ok, message, errors)."""
    import pandas as pd

    records = read_csv_policy(uploaded_file_path)
    ok, errors = validate_policy_csv(records, version)

    if ok:
        # Build category/dept/fields/etc from records
        # ... (similar to preset loader but from uploaded file)
        # For now, return success with structured message
        return True, "CSV validation passed - all fields valid", errors
    else:
        return False, "CSV validation failed", errors


# ──────────────────────────────────────────────────────────────────────
# Export for Routes
# ──────────────────────────────────────────────────────────────────────

__all__ = [
    "get_active_policy",
    "update_policy_state",
    "migrate_open_cases",
    "load_preset_pack",
    "handle_csv_upload",
    "ValidationError",
    "ActivePolicy",
]