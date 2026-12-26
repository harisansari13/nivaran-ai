"""Offline unseen-scenario tests for NivaranAI Pass 4 hardening & hackathon extensions."""

import sys
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import cache as cache_mod  # noqa: E402
from app.agents import intake as intake_mod  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.extensions import (  # noqa: E402
    adapt_csv_row,
    adapt_incoming_payload,
    clear_policy_rules,
    clear_post_hooks,
    register_policy_rule,
    register_post_hook,
)
from app.main import app  # noqa: E402
from app.security import create_access_token, limiter  # noqa: E402
from app.utils import mask_pii  # noqa: E402
from app.worker import AsyncWorkerRuntime  # noqa: E402


@pytest.fixture(autouse=True)
def _offline_mock_mode(monkeypatch):
    """Ensure unseen-scenario tests run strictly offline without calling live Gemini."""
    monkeypatch.setenv("LLM_BENCHMARK_MODE", "mock")
    get_settings.cache_clear()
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


def test_root_readyz_honest_redis_and_worker_backoff(monkeypatch):
    limiter.reset()
    cache_mod._REDIS_CLIENTS.clear()

    # Worker backoff progression 3s -> 6s -> 12s -> 24s -> 30s cap and reset
    rt = AsyncWorkerRuntime()
    delays = [rt._record_redis_pop_failure(ConnectionError("refused"), now=100.0 + i * 70.0) for i in range(6)]
    assert delays == [3.0, 6.0, 12.0, 24.0, 30.0, 30.0]
    rt._reset_redis_backoff()
    assert rt._redis_failure_count == 0
    assert rt._redis_backoff_sec == 0.0

    with TestClient(app) as client:
        root_resp = client.get("/")
        assert root_resp.status_code == 200
        root_body = root_resp.json()
        assert root_body["service"] == "NivaranAI API"
        assert root_body["status"] == "ok"
        assert root_body["health"] == "/healthz"
        assert root_body["ready"] == "/readyz"

    # Unreachable Redis port must not hang /readyz and must report redis_reachable=False honestly
    monkeypatch.setenv("REDIS_URL", "redis://127.0.0.1:59999/0")
    get_settings.cache_clear()
    try:
        with TestClient(app) as client:
            t0 = time.monotonic()
            rz = client.get("/readyz")
            elapsed = time.monotonic() - t0
            assert rz.status_code == 200
            assert elapsed < 3.0
            body = rz.json()
            assert body["redis_reachable"] is False
            assert body["queue_backend"] == "redis_unreachable_fallback"
            assert body["status"] == "degraded"
    finally:
        cache_mod._REDIS_CLIENTS.clear()
        get_settings.cache_clear()


def test_unseen_marathi_devanagari_and_hinglish_intake_offline():
    limiter.reset()
    with TestClient(app) as client:
        mr_resp = client.post(
            "/api/grievances/draft",
            json={
                "complaint_text": "वजिराबाद, नांदेड येथे ३ दिवसांपासून पाणी पुरवठा बंद आहे 🙏 कृपया मदत करा",
                "original_language": "auto",
            },
        )
        assert mr_resp.status_code == 200
        mr_draft = mr_resp.json()["draft"]
        assert mr_draft["original_language"] == "mr"
        assert mr_draft["broad_location_taluka"] == "Nanded"
        assert mr_draft["broad_location_locality"] == "Vazirabad"
        assert mr_draft["suggested_category_id"] in {"C003", "C004", "C005"}

        hinglish_resp = client.post(
            "/api/grievances/draft",
            json={
                "complaint_text": "Cidco Nanded me streetlight 4 din se band hai yaar, bahut dark hai raat ko!",
                "original_language": "auto",
            },
        )
        assert hinglish_resp.status_code == 200
        hl_draft = hinglish_resp.json()["draft"]
        assert hl_draft["original_language"] == "hi"
        assert hl_draft["broad_location_taluka"] == "Nanded"
        assert hl_draft["broad_location_locality"] == "Cidco"
        assert hl_draft["suggested_category_id"] == "C009"

    # Markdown-fenced + extra-prose LLM JSON parses cleanly
    fenced = 'Sure! Here is the JSON:\n```json\n{"original_language": "mr", "suggested_category_id": "C004"}\n```\nHope this helps.'
    parsed = intake_mod._parse_llm_json_payload(fenced)
    assert parsed["suggested_category_id"] == "C004"
    assert intake_mod.normalize_devanagari_digits("३ दिवस") == "3 दिवस"


def test_malformed_gemini_json_falls_back_safely_to_human_review(monkeypatch):
    limiter.reset()
    monkeypatch.setenv("LLM_BENCHMARK_MODE", "false")
    get_settings.cache_clear()

    class BrokenGenAIClient:
        class models:
            @staticmethod
            def generate_content(**_kwargs):
                return SimpleNamespace(text="```json\n{malformed_json: [1, 2,\n```")

    monkeypatch.setattr(intake_mod, "get_genai_client", lambda: BrokenGenAIClient())

    try:
        with TestClient(app) as client:
            resp = client.post(
                "/api/grievances/draft",
                json={
                    "complaint_text": "Main road near Mukhed Main Bazaar has deep potholes and waterlogging.",
                    "original_language": "auto",
                },
            )
            assert resp.status_code == 200
            draft = resp.json()["draft"]
            assert draft["extractor_engine"] == "llm-safe-review-fallback"
            assert draft["confidence"] <= 0.65
            assert any("fallback" in m.lower() for m in draft["missing_details"])
    finally:
        get_settings.cache_clear()


def test_indian_pii_masking_and_403_guardrail_on_sensitive_case():
    limiter.reset()
    raw = (
        "Urgent harassment complaint at Vazirabad, Nanded. Call +91 98230-09911 or "
        "email victim.help@example.org. Aadhaar 4567 8901 2345."
    )
    masked = mask_pii(raw)
    assert "98230" not in masked
    assert "victim.help@example.org" not in masked
    assert "4567 8901 2345" not in masked
    assert "[PHONE_REDACTED]" in masked
    assert "[EMAIL_REDACTED]" in masked
    assert "[ID_REDACTED]" in masked

    officer_headers = {
        "Authorization": f"Bearer {create_access_token(email='officer@nivaran.local', role='OFFICER', name='Test Officer')}"
    }

    with TestClient(app) as client:
        settled = _submit_and_wait(
            client,
            {
                "complaint_text": raw,
                "original_language": "en",
                "confirmed_category_id": "C017",
                "confirmed_taluka": "Nanded",
                "confirmed_locality": "Vazirabad",
            },
        )
        grv = settled["grievance"]
        gid = grv["grievance_id"]
        assert grv["status"] == "HUMAN_REVIEW"
        assert grv["sensitive"] is True
        assert "98230" not in grv["complaint_text"]
        assert "victim.help@example.org" not in grv["complaint_text"]
        assert "4567 8901 2345" not in grv["complaint_text"]
        assert grv["broad_location_locality"] == "Protected Locality (Identity Hidden)"

        tracked = client.get(f"/api/grievances/{gid}").json()["grievance"]
        assert "98230" not in tracked["complaint_text"]
        assert "victim.help@example.org" not in tracked["complaint_text"]
        assert "4567 8901 2345" not in tracked["complaint_text"]

        blocked = client.patch(
            f"/api/grievances/{gid}/status",
            headers=officer_headers,
            json={"status": "AUTO_RESOLVED", "ai_auto_closed": True},
        )
        assert blocked.status_code == 403

        logs = client.get(f"/api/audit-logs?grievance_id={gid}", headers=officer_headers).json()["audit_logs"]
        assert len(logs) >= 2
        for entry in logs:
            assert "98230" not in entry["reasoning"]
            assert "victim.help@example.org" not in entry["reasoning"]
            assert "4567 8901 2345" not in entry["reasoning"]


def test_distinct_duplicate_tickets_preserved_and_sla_breach_aged_48h_96h():
    limiter.reset()
    with TestClient(app) as client:
        # C006 has sla_days=2; aged 48h and 96h both exceed 2-day SLA threshold
        t1 = _submit_and_wait(
            client,
            {
                "complaint_text": "Garbage collection vehicle missed Ward 5 in Loha for two days.",
                "original_language": "en",
                "confirmed_category_id": "C006",
                "confirmed_taluka": "Loha",
                "confirmed_locality": "Loha Bypass",
                "simulated_hours_ago": 48,
            },
        )
        t2 = _submit_and_wait(
            client,
            {
                "complaint_text": "Garbage collection vehicle missed Ward 5 in Loha for four days.",
                "original_language": "en",
                "confirmed_category_id": "C006",
                "confirmed_taluka": "Loha",
                "confirmed_locality": "Loha Bypass",
                "simulated_hours_ago": 96,
            },
        )
        g1, g2 = t1["grievance"], t2["grievance"]
        assert g1["grievance_id"] != g2["grievance_id"]
        assert g1["sla_breach_risk"] is True
        assert g2["sla_breach_risk"] is True
        assert client.get(f"/api/grievances/{g1['grievance_id']}").status_code == 200
        assert client.get(f"/api/grievances/{g2['grievance_id']}").status_code == 200


def test_extension_policy_rule_failing_post_hook_and_schema_adapters():
    limiter.reset()
    clear_policy_rules()
    clear_post_hooks()

    hook_calls = []

    @register_policy_rule("FORCE_REVIEW_WARD_99")
    def force_ward_99_review(state, _category_row):
        if "ward 99" in (state.get("complaint_text") or "").lower():
            return {
                "force_human_review": True,
                "rule_id": "FORCE_REVIEW_WARD_99",
                "reason": "Ward 99 pilot escalation rule requires officer sign-off.",
            }
        return None

    @register_post_hook(event="post_submission", name="failing_sms_webhook")
    def failing_hook(context):
        hook_calls.append(context["grievance"]["grievance_id"])
        raise RuntimeError("Simulated third-party webhook timeout")

    # Verify schema adapters normalize extra incoming/CSV fields safely
    adapted_req = adapt_incoming_payload(
        {
            "citizen_text": "Streetlight broken near Ward 99, Nanded.",
            "lang": "en",
            "taluka": "Nanded",
            "ward": "Ward 99",
            "external_portal_id": "MAHA-2026-88",
        }
    )
    assert adapted_req["complaint_text"].startswith("Streetlight broken")
    assert adapted_req["confirmed_locality"] == "Ward 99"
    assert adapted_req["extra_metadata"]["external_portal_id"] == "MAHA-2026-88"

    adapted_csv = adapt_csv_row(
        {"\ufeffcategory_id": " C009 ", "unseen_col": "custom_val"},
        known_columns={"category_id"},
    )
    assert adapted_csv["category_id"] == "C009"
    assert adapted_csv["extra_metadata"]["unseen_col"] == "custom_val"

    try:
        with TestClient(app) as client:
            settled = _submit_and_wait(
                client,
                {
                    "complaint_text": "Streetlight not working in Ward 99, Nanded since yesterday.",
                    "original_language": "en",
                    "confirmed_category_id": "C009",
                    "confirmed_taluka": "Nanded",
                    "confirmed_locality": "Ward 99",
                },
            )
            grv = settled["grievance"]
            assert grv["status"] == "HUMAN_REVIEW"
            assert "Ward 99 pilot escalation rule" in grv["policy_gate_reason"]
            assert grv["grievance_id"] in hook_calls
    finally:
        clear_policy_rules()
        clear_post_hooks()
