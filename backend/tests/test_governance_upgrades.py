"""Offline Phase 1 governance tests: SHA-256 audit verifier, AI override telemetry, two-key verification, prod guard."""

import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.agents.action_agent import record_audit_entry  # noqa: E402
from app.config import enforce_production_benchmark_guard, get_settings  # noqa: E402
from app.database import AuditLog, SessionLocal, get_store, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.security import create_access_token, limiter  # noqa: E402


@pytest.fixture(autouse=True)
def _isolated_offline_env(monkeypatch):
    """Run governance tests strictly offline (mock LLM + local SQLite DataStore, never mutating live Supabase)."""
    monkeypatch.setenv("LLM_BENCHMARK_MODE", "mock")
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_KEY", raising=False)
    monkeypatch.setattr("app.database.get_supabase_client", lambda: None)
    get_settings.cache_clear()
    init_db()
    yield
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
        db = SessionLocal()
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
        db = SessionLocal()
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
            db = SessionLocal()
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
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("LLM_BENCHMARK_MODE", "mock")
    monkeypatch.setenv("JWT_SECRET_KEY", "x" * 40)
    get_settings.cache_clear()

    with pytest.raises(RuntimeError, match="LLM_BENCHMARK_MODE=mock"):
        enforce_production_benchmark_guard()

    with pytest.raises(RuntimeError, match="LLM_BENCHMARK_MODE=mock"):
        with TestClient(app):
            pass

    get_settings.cache_clear()
