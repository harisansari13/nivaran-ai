"""Extension 06: Recurring Hotspots & Possible Root Causes Analyzer.

Strictly separates two distinct civic patterns:
1. SINGLE_INCIDENT_CLUSTER: Multiple reports of ONE event in the same locality
   within a short window (<= 7 days), with no prior completed repair cycle in between.
2. RECURRING_HOTSPOT: Separate incidents returning in the same locality + related
   infrastructure categories across distinct dates (weeks/months apart) AFTER
   earlier completed repairs.
"""

from __future__ import annotations

import json
import threading
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.clock import now_iso

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
STORE_FILE = DATA_DIR / "ext6_hotspots_store.json"

_LOCK = threading.RLock()
_APPROVED_HOTSPOTS: Dict[str, Dict[str, Any]] = {}
_PERSISTENCE_ENABLED = True

# Clean seeded Nanded historical repair records for out-of-the-box jury comparison
SEEDED_HISTORICAL_RECORDS: List[Dict[str, Any]] = [
    # Recurring Hotspot example (Wazirabad Water/Road — 3 cycles months apart after repairs)
    {
        "grievance_id": "HIST-WAZ-2026-01",
        "date": "2026-04-12T09:00:00+00:00",
        "locality": "Wazirabad",
        "category": "Water Supply",
        "prior_status": "RESOLVED",
    },
    {
        "grievance_id": "HIST-WAZ-2026-02",
        "date": "2026-07-28T14:30:00+00:00",
        "locality": "Wazirabad",
        "category": "Roads & Footpaths",
        "prior_status": "RESOLVED",
    },
    {
        "grievance_id": "HIST-WAZ-2026-03",
        "date": "2026-11-18T11:15:00+00:00",
        "locality": "Wazirabad",
        "category": "Water Supply",
        "prior_status": "OPEN",
    },
    # Single-Incident Burst example (Vazirabad Naka — 3 same-day reports of ONE burst pipe)
    {
        "grievance_id": "BURST-SHIV-2026-101",
        "date": "2026-12-28T08:10:00+00:00",
        "locality": "Shivaji Nagar",
        "category": "Water Supply",
        "prior_status": "OPEN",
    },
    {
        "grievance_id": "BURST-SHIV-2026-102",
        "date": "2026-12-28T09:40:00+00:00",
        "locality": "Shivaji Nagar",
        "category": "Water Supply",
        "prior_status": "OPEN",
    },
    {
        "grievance_id": "BURST-SHIV-2026-103",
        "date": "2026-12-29T07:20:00+00:00",
        "locality": "Shivaji Nagar",
        "category": "Water Supply",
        "prior_status": "OPEN",
    },
]

_INFRA_FAMILY = {
    "water supply": "WATER_ROAD_INFRA",
    "water": "WATER_ROAD_INFRA",
    "roads & footpaths": "WATER_ROAD_INFRA",
    "roads": "WATER_ROAD_INFRA",
    "drainage": "WATER_ROAD_INFRA",
    "pipeline leakage": "WATER_ROAD_INFRA",
    "street lighting": "ELECTRICAL_INFRA",
    "electricity": "ELECTRICAL_INFRA",
}


def _load_from_disk() -> None:
    if not _PERSISTENCE_ENABLED or not STORE_FILE.exists():
        return
    try:
        raw = json.loads(STORE_FILE.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            _APPROVED_HOTSPOTS.clear()
            _APPROVED_HOTSPOTS.update(raw)
    except Exception:
        pass


def _save_to_disk() -> None:
    if not _PERSISTENCE_ENABLED:
        return
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        STORE_FILE.write_text(json.dumps(_APPROVED_HOTSPOTS, indent=2), encoding="utf-8")
    except Exception:
        pass


def reset_ext6_store(*, persist: bool = True) -> None:
    global _PERSISTENCE_ENABLED
    with _LOCK:
        _PERSISTENCE_ENABLED = persist
        _APPROVED_HOTSPOTS.clear()
        if persist and STORE_FILE.exists():
            _save_to_disk()


_load_from_disk()


def _parse_dt(ts: Any) -> Optional[datetime]:
    if not ts:
        return None
    if isinstance(ts, datetime):
        return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
    try:
        dt = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except Exception:
        return None


def _family_for(category: str) -> str:
    low = (category or "").strip().lower()
    for key, fam in _INFRA_FAMILY.items():
        if key in low:
            return fam
    return low or "GENERAL_CIVIC"


def analyze_hotspots(
    records: Optional[List[Dict[str, Any]]] = None,
    *,
    include_seeded: bool = True,
) -> Dict[str, Any]:
    """Classify locality+category groups into SINGLE_INCIDENT_CLUSTER vs RECURRING_HOTSPOT."""
    combined: List[Dict[str, Any]] = []
    if include_seeded:
        combined.extend(SEEDED_HISTORICAL_RECORDS)
    for r in records or []:
        gid = r.get("grievance_id")
        date_val = r.get("date") or r.get("submission_date") or r.get("created_at")
        loc = str(r.get("locality") or r.get("broad_location_locality") or "").strip()
        cat = str(r.get("category") or r.get("category_id") or "General").strip()
        status = str(r.get("prior_status") or r.get("status") or "OPEN").upper()
        if gid and loc and date_val:
            combined.append(
                {
                    "grievance_id": gid,
                    "date": str(date_val),
                    "locality": loc,
                    "category": cat,
                    "prior_status": status,
                }
            )

    grouped: Dict[tuple, List[Dict[str, Any]]] = defaultdict(list)
    for item in combined:
        key = (item["locality"].lower(), _family_for(item["category"]))
        grouped[key].append(item)

    single_incident_clusters: List[Dict[str, Any]] = []
    recurring_hotspots: List[Dict[str, Any]] = []

    with _LOCK:
        approvals = dict(_APPROVED_HOTSPOTS)

    for (loc_low, fam), items in grouped.items():
        if len(items) < 2:
            continue
        parsed = []
        for it in items:
            dt = _parse_dt(it["date"])
            if dt:
                parsed.append((dt, it))
        if len(parsed) < 2:
            continue
        parsed.sort(key=lambda x: x[0])

        span_days = max(0, (parsed[-1][0] - parsed[0][0]).days)
        prior_resolved = sum(
            1 for _, it in parsed[:-1] if it["prior_status"] in {"RESOLVED", "VERIFIED_RESOLVED", "CLOSED"}
        )
        locality_display = parsed[0][1]["locality"]
        categories = sorted({it["category"] for _, it in parsed})
        cited = [
            {
                "grievance_id": it["grievance_id"],
                "date": it["date"][:10],
                "locality": it["locality"],
                "category": it["category"],
                "prior_status": it["prior_status"],
            }
            for _, it in parsed
        ]

        if span_days > 21 and prior_resolved >= 1:
            hid = f"HS-{loc_low[:3].upper()}-{fam[:5]}"
            approval = approvals.get(hid)
            recurring_hotspots.append(
                {
                    "hotspot_id": hid,
                    "pattern_type": "RECURRING_HOTSPOT",
                    "locality": locality_display,
                    "categories_involved": categories,
                    "incident_count": len(cited),
                    "time_span_days": span_days,
                    "cited_cases": cited,
                    "possible_root_cause": (
                        f"Repeated {', '.join(categories)} incidents across {len(cited)} separate cycles "
                        f"over {span_days} days after earlier completed repairs point to an underlying "
                        f"aging or damaged infrastructure asset in {locality_display}."
                    ),
                    "uncertainty_note": (
                        "Historical pattern suggests a recurring infrastructure fault, but underground "
                        "pipe or subsurface damage cannot be confirmed without a physical field inspection."
                    ),
                    "preventive_inspection_proposal": {
                        "proposal_id": f"PROP-{hid}",
                        "action": f"Schedule joint preventive engineering inspection in {locality_display} ({', '.join(categories)}).",
                        "status": approval["status"] if approval else "PROPOSED",
                        "approved_by": approval.get("approved_by") if approval else None,
                        "approved_at": approval.get("approved_at") if approval else None,
                    },
                }
            )
        elif span_days <= 7:
            cid = f"CL-{loc_low[:3].upper()}-{fam[:5]}"
            single_incident_clusters.append(
                {
                    "cluster_id": cid,
                    "pattern_type": "SINGLE_INCIDENT_CLUSTER",
                    "label": "Single Incident (Multiple Reports of One Event)",
                    "locality": locality_display,
                    "categories_involved": categories,
                    "incident_count": len(cited),
                    "time_span_days": span_days,
                    "cited_cases": cited,
                    "note": (
                        "Several reports of ONE leak/event within a short window — grouped for a "
                        "single coordinated response, NOT a recurring root-cause hotspot."
                    ),
                }
            )

    return {
        "generated_at": now_iso(),
        "single_incident_clusters": single_incident_clusters,
        "recurring_hotspots": recurring_hotspots,
    }


def approve_preventive_inspection(
    hotspot_id: str,
    *,
    approved_by: str = "OFFICER",
    store: Any = None,
) -> Dict[str, Any]:
    ts = now_iso()
    record = {
        "hotspot_id": hotspot_id,
        "status": "APPROVED_BY_OFFICER",
        "approved_by": approved_by,
        "approved_at": ts,
    }
    with _LOCK:
        _APPROVED_HOTSPOTS[hotspot_id] = record
        _save_to_disk()

    if store is not None:
        try:
            from app.agents.action_agent import record_audit_entry

            record_audit_entry(
                store=store,
                grievance_id=None,
                actor="HUMAN_OFFICER",
                model_or_agent="ext6_hotspot_analyzer",
                confidence=1.0,
                tool_or_action="PREVENTIVE_INSPECTION_APPROVED",
                policy_rule_applied="EXT6_ROOT_CAUSE_ACTION",
                reasoning=f"Officer ({approved_by}) approved preventive inspection for hotspot {hotspot_id}.",
            )
        except Exception:
            pass
    return record
