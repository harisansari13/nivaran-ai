"""Offline verification tests for HackFusion 4.0 Extension 05 & Extension 06."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app.clock import advance_clock, reset_clock
from app.ext5_silence import (
    SILENCE_INVARIANT_NOTE,
    check_silent_citizens,
    get_silence_state,
    reset_ext5_store,
)
from app.hotspot_analyzer import (
    analyze_hotspots,
    approve_preventive_inspection,
    reset_ext6_store,
)


@pytest.fixture(autouse=True)
def _clean_stores():
    reset_clock()
    reset_ext5_store(persist=False)
    reset_ext6_store(persist=False)
    yield
    reset_clock()
    reset_ext5_store(persist=False)
    reset_ext6_store(persist=False)


def test_ext5_silence_sends_reminder_flags_urgent_and_never_auto_closes():
    filed_at = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    grievances = [
        {
            "grievance_id": "GRV-EXT5-URGENT-01",
            "status": "PROPOSED_RESOLUTION",
            "urgency": "High",
            "updated_at": filed_at,
            "submission_date": filed_at,
        },
        {
            "grievance_id": "GRV-EXT5-NORM-02",
            "status": "OPEN",
            "urgency": "Low",
            "missing_required_fields": ["nearest_landmark"],
            "updated_at": filed_at,
            "submission_date": filed_at,
        },
    ]

    # Advance simulated clock +30h -> both exceed 24h threshold
    advance_clock(hours=30)
    res1 = check_silent_citizens(grievances, threshold_hours=24.0)
    assert res1["reminders_sent_count"] == 2
    assert res1["auto_closed_count"] == 0
    assert res1["invariant_note"] == SILENCE_INVARIANT_NOTE
    assert "GRV-EXT5-URGENT-01" in res1["urgent_flagged_ids"]
    assert "GRV-EXT5-NORM-02" not in res1["urgent_flagged_ids"]

    state = get_silence_state()
    assert state["urgent_flags"]["GRV-EXT5-URGENT-01"] is True

    # Running again in same bucket is strictly idempotent (no duplicate reminder spam)
    res2 = check_silent_citizens(grievances, threshold_hours=24.0)
    assert res2["reminders_sent_count"] == 0
    assert res2["auto_closed_count"] == 0


def test_ext6_separates_single_incident_cluster_from_recurring_hotspot():
    records = [
        # Single-incident burst: 3 same-day reports of ONE leak
        {
            "grievance_id": "BURST-1",
            "date": "2026-12-28T08:00:00+00:00",
            "locality": "Degloor Naka",
            "category": "Water Supply",
            "prior_status": "OPEN",
        },
        {
            "grievance_id": "BURST-2",
            "date": "2026-12-28T10:00:00+00:00",
            "locality": "Degloor Naka",
            "category": "Water Supply",
            "prior_status": "OPEN",
        },
        {
            "grievance_id": "BURST-3",
            "date": "2026-12-29T06:00:00+00:00",
            "locality": "Degloor Naka",
            "category": "Water Supply",
            "prior_status": "OPEN",
        },
        # Recurring post-repair hotspot: months apart after completed repairs
        {
            "grievance_id": "REC-1",
            "date": "2026-03-10T09:00:00+00:00",
            "locality": "Taroda Khurd",
            "category": "Water Supply",
            "prior_status": "RESOLVED",
        },
        {
            "grievance_id": "REC-2",
            "date": "2026-06-22T12:00:00+00:00",
            "locality": "Taroda Khurd",
            "category": "Roads & Footpaths",
            "prior_status": "RESOLVED",
        },
        {
            "grievance_id": "REC-3",
            "date": "2026-10-05T15:00:00+00:00",
            "locality": "Taroda Khurd",
            "category": "Water Supply",
            "prior_status": "OPEN",
        },
    ]

    result = analyze_hotspots(records, include_seeded=False)
    assert len(result["single_incident_clusters"]) == 1
    assert len(result["recurring_hotspots"]) == 1

    cluster = result["single_incident_clusters"][0]
    assert cluster["locality"] == "Degloor Naka"
    assert cluster["pattern_type"] == "SINGLE_INCIDENT_CLUSTER"

    hotspot = result["recurring_hotspots"][0]
    assert hotspot["locality"] == "Taroda Khurd"
    assert hotspot["pattern_type"] == "RECURRING_HOTSPOT"
    assert len(hotspot["cited_cases"]) == 3
    assert "cannot be confirmed without a physical field inspection" in hotspot["uncertainty_note"].lower()
    assert hotspot["preventive_inspection_proposal"]["status"] == "PROPOSED"

    # Officer approves preventive inspection
    approved = approve_preventive_inspection(hotspot["hotspot_id"], approved_by="officer@nivaran.local")
    assert approved["status"] == "APPROVED_BY_OFFICER"

    refreshed = analyze_hotspots(records, include_seeded=False)
    assert refreshed["recurring_hotspots"][0]["preventive_inspection_proposal"]["status"] == "APPROVED_BY_OFFICER"
