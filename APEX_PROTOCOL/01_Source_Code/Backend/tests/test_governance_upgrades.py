"""Offline Phase 1 governance tests: SHA-256 audit verifier, AI override telemetry, two-key verification, prod guard."""

import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import database as db_mod  # noqa: E402
from app.agents.action_agent import record_audit_entry  # noqa: E402
from app.agents.intake import extract_grievance_draft  # noqa: E402
from app.agents.policy_gate import policy_gate_node  # noqa: E402
from app.config import enforce_production_benchmark_guard, get_settings  # noqa: E402
from app.database import AuditLog, Base, get_store  # noqa: E402
from app.main import app  # noqa: E402
from app.security import create_access_token, limiter  # noqa: E402
from app.utils import TraceRecorder  # noqa: E402
from scripts.ingest_csv import ensure_seeded  # noqa: E402


@pytest.fixture(autouse=True)
def _isolated_offline_env(monkeypatch, tmp_path):
    """Run governance tests strictly offline (mock LLM + isolated tmp SQLite DB, never mutating live Supabase)."""
    monkeypatch.setenv("LLM_BENCHMARK_MODE", "mock")
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_KEY", raising=False)
    monkeypatch.delenv("REDIS_URL", raising=False)
    monkeypatch.setattr("app.database.get_supabase_client", lambda: None)

    test_db_path = tmp_path / "gov_test.db"
    test_engine = create_engine(
        f"sqlite:///{test_db_path}",
        connect_args={"check_same_thread": False},
    )
    TestSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    monkeypatch.setattr("app.database.engine", test_engine)
    monkeypatch.setattr("app.database.SessionLocal", TestSessionLocal)
    monkeypatch.setattr("app.main.SessionLocal", TestSessionLocal)
    monkeypatch.setattr("app.worker.SessionLocal", TestSessionLocal)

    get_settings.cache_clear()
    Base.metadata.create_all(bind=test_engine)
    db = TestSessionLocal()
    try:
        ensure_seeded(db)
    finally:
        db.close()

    yield
    test_engine.dispose()
    get_settings.cache_clear()


def _submit_and_wait(client: TestClient, payload: dict) -> dict:
    resp = client.post("/api/grievances", json=payload)
    assert resp.status_code == 202
    accepted = resp.json()
    deadline = time.monotonic() + 25.0
    while time.monotonic() < deadline:
        st = client.get(accepted["poll_url"])
        assert st.status_code == 200
        body = st.json()
        if body.get("is_terminal"):
            return body
        time.sleep(0.05)
    raise AssertionError(f"Ticket {accepted['ticket_id']} did not settle in time")


def test_sha256_hash_chained_audit_ledger_and_tamper_detection():
    limiter.reset()
    with TestClient(app) as client:
        db = db_mod.SessionLocal()
        try:
            store = get_store(db)
            assert not store.using_supabase
            e1 = record_audit_entry(
                store=store,
                grievance_id="GRV-2026-CHAIN1",
                actor="AI_SYSTEM",
                model_or_agent="test_chain_agent",
                confidence=0.92,
                tool_or_action="chain_step_1",
                policy_rule_applied="CHAIN_RULE_1",
                reasoning="Initial chained audit entry for governance test.",
            )
            e2 = record_audit_entry(
                store=store,
                grievance_id="GRV-2026-CHAIN2",
                actor="HUMAN_OFFICER",
                model_or_agent="officer@nivaran.local",
                confidence=None,
                tool_or_action="chain_step_2",
                policy_rule_applied="CHAIN_RULE_2",
                reasoning="Second chained audit entry linked to first.",
            )
            assert e1["entry_hash"]
            assert e2["prev_hash"] == e1["entry_hash"]
        finally:
            db.close()

        verify_ok = client.get("/api/audit/verify")
        assert verify_ok.status_code == 200
        v_body = verify_ok.json()
        assert v_body["valid"] is True
        assert v_body["verified_chain_entries"] >= 2
        assert v_body["head_hash"]

        # Mutate the stored reasoning of the latest chained row directly in SQLite to simulate DB tampering
        tampered_id = e2["log_id"]
        db = db_mod.SessionLocal()
        original_reasoning = e2["reasoning"]
        try:
            row = db.query(AuditLog).filter(AuditLog.log_id == tampered_id).first()
            assert row is not None
            row.reasoning = "TAMPERED_RECORD_WITHOUT_REHASH"
            db.commit()
        finally:
            db.close()

        try:
            verify_bad = client.get("/api/audit/verify")
            assert verify_bad.status_code == 200
            bad_body = verify_bad.json()
            assert bad_body["valid"] is False
            assert bad_body["first_tampered_id"] == str(tampered_id)
        finally:
            # Restore original reasoning so local SQLite remains clean for subsequent tests
            db = db_mod.SessionLocal()
            try:
                row = db.query(AuditLog).filter(AuditLog.log_id == tampered_id).first()
                if row is not None:
                    row.reasoning = original_reasoning
                    db.commit()
            finally:
                db.close()


def test_language_wise_ai_vs_human_override_telemetry_and_disclosure():
    limiter.reset()
    officer_headers = {
        "Authorization": f"Bearer {create_access_token(email='officer@nivaran.local', role='OFFICER', name='Gov Officer')}"
    }
    with TestClient(app) as client:
        # 1. Marathi case agreed by citizen (matches AI predicted category/priority)
        mr_settled = _submit_and_wait(
            client,
            {
                "complaint_text": "शिवाजी नगर, नांदेड येथे ३ दिवसांपासून पाणी पुरवठा बंद आहे.",
                "original_language": "mr",
                "detected_language": "mr",
                "confirmed_category_id": "C004",
                "ai_predicted_category": "C004",
                "ai_predicted_department": "D002",
                "ai_predicted_priority": "Medium",
                "confirmed_urgency": "Medium",
                "confirmed_taluka": "Nanded",
                "confirmed_locality": "Shivaji Nagar",
            },
        )
        assert mr_settled["grievance"]["human_overridden"] is False
        assert "ai_disclosure" in mr_settled["grievance"]
        assert "human officer remains accountable" in mr_settled["grievance"]["ai_disclosure"].lower()

        # 2. Hindi case overridden by citizen at Confirmation Gate (changed category + priority)
        hi_settled = _submit_and_wait(
            client,
            {
                "complaint_text": "नांदेड में मुख्य सड़क पर बड़े गड्ढे हैं और लाइट बंद है।",
                "original_language": "hi",
                "detected_language": "hi",
                "confirmed_category_id": "C009",
                "ai_predicted_category": "C001",
                "ai_predicted_department": "D001",
                "ai_predicted_priority": "High",
                "confirmed_urgency": "Critical",
                "confirmed_taluka": "Nanded",
                "confirmed_locality": "Cidco",
            },
        )
        hi_grv = hi_settled["grievance"]
        assert hi_grv["human_overridden"] is True
        assert hi_grv["override_source"] == "CITIZEN_GATE"
        assert "category" in hi_grv["override_fields"]

        # 3. English case agreed initially, then re-routed by officer -> OFFICER_PANEL override
        en_settled = _submit_and_wait(
            client,
            {
                "complaint_text": "Streetlight not working near Cidco Nanded for three nights.",
                "original_language": "en",
                "detected_language": "en",
                "confirmed_category_id": "C009",
                "ai_predicted_category": "C009",
                "ai_predicted_department": "D005",
                "ai_predicted_priority": "Medium",
                "confirmed_urgency": "Medium",
                "confirmed_taluka": "Nanded",
                "confirmed_locality": "Cidco",
            },
        )
        en_gid = en_settled["grievance"]["grievance_id"]
        reassign_resp = client.patch(
            f"/api/grievances/{en_gid}/assign",
            headers=officer_headers,
            json={
                "department_id": "D001",
                "assigned_officer": "PWD Duty Officer",
                "urgency": "High",
            },
        )
        assert reassign_resp.status_code == 200
        assert reassign_resp.json()["grievance"]["human_overridden"] is True
        assert reassign_resp.json()["grievance"]["override_source"] == "OFFICER_PANEL"

        gov_resp = client.get("/api/analytics/governance")
        assert gov_resp.status_code == 200
        lang_acc = gov_resp.json()["language_accuracy"]
        assert lang_acc["MR"]["total_cases"] >= 1
        assert lang_acc["HI"]["total_cases"] >= 1
        assert lang_acc["EN"]["total_cases"] >= 1
        assert lang_acc["HI"]["human_override_rate_pct"] > 0.0
        assert lang_acc["EN"]["human_override_rate_pct"] > 0.0


def test_two_key_outcome_verification_and_disposal_vs_verified_rates():
    limiter.reset()
    officer_headers = {
        "Authorization": f"Bearer {create_access_token(email='officer@nivaran.local', role='OFFICER', name='TwoKey Officer')}"
    }
    with TestClient(app) as client:
        s1 = _submit_and_wait(
            client,
            {
                "complaint_text": "Garbage collection bin overflowing in Ardhapur Main Road.",
                "original_language": "en",
                "confirmed_category_id": "C006",
                "confirmed_taluka": "Ardhapur",
                "confirmed_locality": "Ardhapur Main Road",
            },
        )
        gid1 = s1["grievance"]["grievance_id"]

        # Resolving without corrective action note >= 5 chars must fail validation (400)
        bad_resolve = client.patch(
            f"/api/grievances/{gid1}/status",
            headers=officer_headers,
            json={"status": "RESOLVED", "corrective_action_note": "ok"},
        )
        assert bad_resolve.status_code == 400

        # Officer resolves with corrective action note + work order ref
        good_resolve = client.patch(
            f"/api/grievances/{gid1}/status",
            headers=officer_headers,
            json={
                "status": "RESOLVED",
                "corrective_action_note": "Cleared garbage bin and scheduled daily pickup van.",
                "work_order_ref": "WO-DEMO-901",
            },
        )
        assert good_resolve.status_code == 200
        g1_res = good_resolve.json()["grievance"]
        assert g1_res["resolved_by"] == "TwoKey Officer <officer@nivaran.local>"
        assert g1_res["work_order_ref"] == "WO-DEMO-901"

        # Two-key Citizen Verification: verified=True -> VERIFIED_RESOLVED
        v1 = client.post(
            f"/api/grievances/{gid1}/verify-outcome",
            json={"verified": True, "feedback": "Cleaned properly this morning."},
        )
        assert v1.status_code == 200
        assert v1.json()["verified"] is True
        assert v1.json()["grievance"]["status"] == "VERIFIED_RESOLVED"
        assert v1.json()["grievance"]["citizen_verified"] is True

        # Second ticket: citizen rejects outcome (verified=False) -> DISPUTED_REOPENED + ESCALATION work-order
        s2 = _submit_and_wait(
            client,
            {
                "complaint_text": "Streetlight bulb broken near Bhokar Station.",
                "original_language": "en",
                "confirmed_category_id": "C009",
                "confirmed_taluka": "Bhokar",
                "confirmed_locality": "Bhokar Station",
            },
        )
        gid2 = s2["grievance"]["grievance_id"]
        v2 = client.post(
            f"/api/grievances/{gid2}/verify-outcome",
            json={"verified": False, "feedback": "Light still does not turn on at night."},
        )
        assert v2.status_code == 200
        assert v2.json()["verified"] is False
        assert v2.json()["grievance"]["status"] == "DISPUTED_REOPENED"
        assert v2.json()["escalation_work_order"]["action_type"] == "ESCALATION"

        analytics = client.get("/api/analytics", headers=officer_headers).json()
        om = analytics["governance"]["outcome_metrics"]
        assert om["administrative_disposal_count"] >= 1
        assert om["citizen_verified_count"] >= 1
        assert om["disputed_reopened_count"] >= 1
        assert 0.0 <= om["citizen_verified_rate_pct"] <= 100.0


def test_production_blocks_benchmark_mock_mode(monkeypatch):
    import asyncio
    from app.worker import worker_runtime

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("LLM_BENCHMARK_MODE", "mock")
    monkeypatch.setenv("JWT_SECRET_KEY", "x" * 40)
    get_settings.cache_clear()

    with pytest.raises(RuntimeError, match="LLM_BENCHMARK_MODE=mock"):
        enforce_production_benchmark_guard()

    with pytest.raises(RuntimeError, match="LLM_BENCHMARK_MODE=mock"):
        with TestClient(app):
            pass

    with pytest.raises(RuntimeError, match="LLM_BENCHMARK_MODE=mock"):
        asyncio.run(worker_runtime.start())

    get_settings.cache_clear()


def test_premature_closure_checker_and_proof_photo_validation():
    limiter.reset()
    admin_headers = {
        "Authorization": f"Bearer {create_access_token(email='admin@nivaran.local', role='ADMIN', name='Nodal Admin', department_id=None)}"
    }
    with TestClient(app) as client:
        settled = _submit_and_wait(
            client,
            {
                "complaint_text": "Main streetlight pole near Vazirabad Chowk has been dark for 5 days.",
                "original_language": "en",
                "confirmed_category_id": "C009",
                "confirmed_taluka": "Nanded",
                "confirmed_locality": "Vazirabad Chowk",
            },
        )
        gid = settled["grievance"]["grievance_id"]

        # Generic note must trigger warning (adequate=False)
        weak_check = client.post(
            f"/api/grievances/{gid}/check-closure",
            headers=admin_headers,
            json={"corrective_action_note": "done"},
        )
        assert weak_check.status_code == 200
        weak_body = weak_check.json()
        assert weak_body["adequate"] is False
        assert weak_body["warning"]

        # Substantive note passes closure quality check
        strong_check = client.post(
            f"/api/grievances/{gid}/check-closure",
            headers=admin_headers,
            json={
                "corrective_action_note": "Replaced faulty LED luminaire and timer relay at Vazirabad Chowk junction.",
                "work_order_ref": "WO-LIGHT-44",
                "proof_photo_url": "https://example.org/proof/light44.jpg",
            },
        )
        assert strong_check.status_code == 200
        strong_body = strong_check.json()
        assert strong_body["adequate"] is True
        assert strong_body["warning"] is None

        # Reject unsafe javascript:/ftp: proof photo URL
        bad_photo = client.patch(
            f"/api/grievances/{gid}/status",
            headers=admin_headers,
            json={
                "status": "RESOLVED",
                "corrective_action_note": "Replaced faulty LED luminaire at junction.",
                "proof_photo_url": "javascript:alert(1)",
            },
        )
        assert bad_photo.status_code == 400

        # Accept safe https:// proof_photo_url and persist it on grievance
        good_resolve = client.patch(
            f"/api/grievances/{gid}/status",
            headers=admin_headers,
            json={
                "status": "RESOLVED",
                "corrective_action_note": "Replaced faulty LED luminaire and tested evening timer at junction.",
                "work_order_ref": "WO-LIGHT-44",
                "proof_photo_url": "https://example.org/proof/light44.jpg",
                "ai_draft_used": True,
            },
        )
        assert good_resolve.status_code == 200
        grv = good_resolve.json()["grievance"]
        assert grv["proof_photo_url"] == "https://example.org/proof/light44.jpg"
        assert grv["ai_draft_used"] is True


def test_officer_ai_draft_reply_copilot_requires_jwt_and_marks_disclaimer():
    limiter.reset()
    officer_headers = {
        "Authorization": f"Bearer {create_access_token(email='water@nivaran.local', role='OFFICER', name='Water Officer', department_id='D002')}"
    }
    with TestClient(app) as client:
        settled = _submit_and_wait(
            client,
            {
                "complaint_text": "शिवाजी नगर, नांदेड येथे ३ दिवसांपासून पाणी पुरवठा बंद आहे.",
                "original_language": "mr",
                "confirmed_category_id": "C004",
                "confirmed_taluka": "Nanded",
                "confirmed_locality": "Shivaji Nagar",
            },
        )
        gid = settled["grievance"]["grievance_id"]

        unauth = client.post(f"/api/grievances/{gid}/draft-reply", json={})
        assert unauth.status_code == 401

        auth_resp = client.post(
            f"/api/grievances/{gid}/draft-reply",
            headers=officer_headers,
            json={},
        )
        assert auth_resp.status_code == 200
        body = auth_resp.json()
        assert body["grievance_id"] == gid
        assert body["ai_generated"] is True
        assert body["language"] == "mr"
        assert "AI-Generated Draft" in body["disclaimer"]
        assert len(body["draft_reply"]) >= 15


def test_offline_deterministic_fallback_classifier_forces_human_review(monkeypatch):
    limiter.reset()
    # Even when benchmark mode is live, Gemini runtime/429 failure must fall back cleanly to REVIEW_REQUIRED
    monkeypatch.setenv("LLM_BENCHMARK_MODE", "live")
    get_settings.cache_clear()

    class _FailingModels:
        def generate_content(self, **_kwargs):
            raise RuntimeError("429 RESOURCE_EXHAUSTED")

    class _FailingGenaiClient:
        models = _FailingModels()

    monkeypatch.setattr("app.agents.intake.get_genai_client", lambda: _FailingGenaiClient())

    db = db_mod.SessionLocal()
    try:
        store = get_store(db)
        draft = extract_grievance_draft(
            complaint_text="vazirabad me 3 din se pani nahi aa raha hai, pipeline leak hai",
            store=store,
            language_hint="auto",
        )
        assert draft["fallback_used"] is True
        assert draft["suggested_status"] == "REVIEW_REQUIRED"
        assert draft["suggested_category_id"] in {"C003", "C004"}
        assert draft["broad_location_taluka"] == "Nanded"

        tracer = TraceRecorder(grievance_id="GRV-TEST-FALLBACK")
        gate = policy_gate_node(
            state={
                "category_id": draft["suggested_category_id"],
                "complaint_text": "vazirabad me 3 din se pani nahi aa raha hai, pipeline leak hai",
                "ai_summary": draft["ai_summary"],
                "urgency": draft["urgency"],
                "sentiment": draft["sentiment"],
                "broad_location_taluka": draft["broad_location_taluka"],
                "broad_location_locality": draft["broad_location_locality"],
                "ai_confidence": 0.96,
                "fallback_used": True,
                "retrieved_cases_preview": [],
            },
            store=store,
            tracer=tracer,
        )
        assert gate["requires_human_review"] is True
        assert gate["status"] == "HUMAN_REVIEW"
        assert gate["resolution_text"] is None
        assert "REVIEW_REQUIRED" in gate["policy_gate_reason"]
    finally:
        db.close()
        get_settings.cache_clear()


def test_department_scoped_officer_rbac_and_multi_level_sla_escalation():
    limiter.reset()
    water_officer_headers = {
        "Authorization": f"Bearer {create_access_token(email='water@nivaran.local', role='OFFICER', name='Water Dept Officer', department_id='D002')}"
    }
    admin_headers = {
        "Authorization": f"Bearer {create_access_token(email='admin@nivaran.local', role='ADMIN', name='District Nodal Admin', department_id=None)}"
    }

    with TestClient(app) as client:
        # D002 Water Supply case (fresh) -> escalation_level 0
        water_ticket = _submit_and_wait(
            client,
            {
                "complaint_text": "No tap water supply in Mudkhed Ward 2 since morning.",
                "original_language": "en",
                "confirmed_category_id": "C004",
                "confirmed_taluka": "Mudkhed",
                "confirmed_locality": "Ward 2",
                "simulated_hours_ago": 0,
            },
        )
        water_gid = water_ticket["grievance"]["grievance_id"]
        assert water_ticket["grievance"]["department_id"] == "D002"
        assert water_ticket["grievance"]["escalation_level"] in {0, 1}

        # D001 PWD Road case (simulated > 240h ago -> exceeds 5d SLA -> L2 breached escalation)
        road_ticket = _submit_and_wait(
            client,
            {
                "complaint_text": "Deep potholes on Degloor Road near School Bus Stop causing accidents.",
                "original_language": "en",
                "confirmed_category_id": "C001",
                "confirmed_taluka": "Degloor",
                "confirmed_locality": "Bus Stand Road",
                "simulated_hours_ago": 240,
            },
        )
        road_gid = road_ticket["grievance"]["grievance_id"]
        assert road_ticket["grievance"]["department_id"] == "D001"
        assert road_ticket["grievance"]["sla_breach_risk"] is True
        assert road_ticket["grievance"]["escalation_level"] == 2

        # Water officer (D002) sees only D002, never D001
        water_list = client.get("/api/grievances", headers=water_officer_headers)
        assert water_list.status_code == 200
        water_body = water_list.json()
        assert water_body["department_scope"] == "D002"
        water_ids = {g["grievance_id"] for g in water_body["grievances"]}
        assert water_gid in water_ids
        assert road_gid not in water_ids

        # Cross-department officer read/action on D001 ticket must be blocked with 403
        cross_detail = client.get(f"/api/grievances/{road_gid}", headers=water_officer_headers)
        assert cross_detail.status_code == 403

        cross_poll = client.get(f"/api/grievances/{road_gid}/status", headers=water_officer_headers)
        assert cross_poll.status_code == 403

        cross_trace = client.get(f"/api/traces/{road_gid}", headers=water_officer_headers)
        assert cross_trace.status_code == 403

        cross_check = client.post(
            f"/api/grievances/{road_gid}/check-closure",
            headers=water_officer_headers,
            json={"corrective_action_note": "Tried closing outside my department"},
        )
        assert cross_check.status_code == 403

        cross_status = client.patch(
            f"/api/grievances/{road_gid}/status",
            headers=water_officer_headers,
            json={"status": "IN_PROGRESS"},
        )
        assert cross_status.status_code == 403

        # Scoped officer analytics must exclude cross-department tickets
        water_analytics = client.get("/api/analytics", headers=water_officer_headers)
        assert water_analytics.status_code == 200
        water_marker_ids = {m["grievance_id"] for m in water_analytics.json()["gis_markers"]}
        assert water_gid in water_marker_ids
        assert road_gid not in water_marker_ids

        # Admin sees both departments and can verify escalation levels including L2 on citizen rejection
        admin_list = client.get("/api/grievances", headers=admin_headers)
        assert admin_list.status_code == 200
        admin_ids = {g["grievance_id"] for g in admin_list.json()["grievances"]}
        assert water_gid in admin_ids and road_gid in admin_ids

        reject = client.post(
            f"/api/grievances/{water_gid}/verify-outcome",
            json={"verified": False, "feedback": "Water pressure still zero."},
        )
        assert reject.status_code == 200
        assert reject.json()["grievance"]["escalation_level"] == 2
        assert reject.json()["grievance"]["status"] == "DISPUTED_REOPENED"


def test_routine_triage_proposes_resolution_instead_of_silent_auto_close():
    limiter.reset()
    admin_headers = {
        "Authorization": f"Bearer {create_access_token(email='admin@nivaran.local', role='ADMIN', name='District Nodal Admin', department_id=None)}"
    }
    db = db_mod.SessionLocal()
    try:
        store = get_store(db)
        tracer = TraceRecorder(grievance_id="GRV-TEST-PROPOSED")
        gate = policy_gate_node(
            state={
                "category_id": "C009",
                "complaint_text": "Streetlight dark near Itwara Market Nanded.",
                "ai_summary": "Streetlight outage at Itwara Market.",
                "urgency": "Medium",
                "sentiment": "Concerned",
                "broad_location_taluka": "Nanded",
                "broad_location_locality": "Itwara",
                "ai_confidence": 0.96,
                "fallback_used": False,
                "retrieved_cases_preview": [],
            },
            store=store,
            tracer=tracer,
        )
        assert gate["status"] == "PROPOSED_RESOLUTION"
        assert gate["status"] != "AUTO_RESOLVED"
        assert gate["resolution_text"]
    finally:
        db.close()

    # Citizen verifies PROPOSED_RESOLUTION -> VERIFIED_RESOLVED; sensitive AI auto-close -> 403
    with TestClient(app) as client:
        settled = _submit_and_wait(
            client,
            {
                "complaint_text": "Streetlight lamp near Itwara Market Nanded is out.",
                "original_language": "en",
                "confirmed_category_id": "C009",
                "confirmed_taluka": "Nanded",
                "confirmed_locality": "Itwara",
            },
        )
        gid = settled["grievance"]["grievance_id"]
        assert settled["status"] != "AUTO_RESOLVED"
        assert settled["status"] in {"PROPOSED_RESOLUTION", "HUMAN_REVIEW"}

        verify_ok = client.post(
            f"/api/grievances/{gid}/verify-outcome",
            json={"verified": True, "feedback": "Verified fixed."},
        )
        assert verify_ok.status_code == 200
        assert verify_ok.json()["grievance"]["status"] == "VERIFIED_RESOLVED"

        sens = _submit_and_wait(
            client,
            {
                "complaint_text": "Confidential harassment near Vazirabad, Nanded.",
                "original_language": "en",
                "confirmed_category_id": "C017",
                "confirmed_taluka": "Nanded",
                "confirmed_locality": "Vazirabad",
            },
        )
        sens_gid = sens["grievance"]["grievance_id"]
        block_resp = client.patch(
            f"/api/grievances/{sens_gid}/status",
            headers=admin_headers,
            json={"status": "AUTO_RESOLVED", "ai_auto_closed": True},
        )
        assert block_resp.status_code == 403
