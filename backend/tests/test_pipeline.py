"""End-to-end tests for NivaranAI 5-agent LangGraph pipeline, guardrails, and REST APIs."""

import sys
import time
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402
from app.security import create_access_token, limiter  # noqa: E402


def _submit_and_wait(client: TestClient, payload: dict) -> dict:
    resp = client.post("/api/grievances", json=payload)
    assert resp.status_code == 202
    accepted = resp.json()
    ticket_id = accepted["ticket_id"]
    assert accepted["status"] == "QUEUED"

    deadline = time.monotonic() + 30.0
    while time.monotonic() < deadline:
        st = client.get(accepted["poll_url"])
        assert st.status_code == 200
        body = st.json()
        if body.get("is_terminal"):
            return body
        time.sleep(0.4)
    raise AssertionError(f"Timed out waiting for async worker to settle ticket {ticket_id}")


def test_full_hackfusion_backend():
    limiter.reset()
    officer_headers = {
        "Authorization": f"Bearer {create_access_token(email='officer@nivaran.local', role='OFFICER', name='Test Officer')}"
    }
    with TestClient(app) as client:
        # 1. Health & Datasets
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["status"] == "healthy"

        cats = client.get("/api/categories")
        assert cats.status_code == 200
        assert cats.json()["count"] == 30

        depts = client.get("/api/departments")
        assert depts.status_code == 200
        assert depts.json()["count"] == 20

        # 2. Citizen Confirmation Gate: Draft Extraction (JSON + multipart form)
        draft_json = client.post(
            "/api/grievances/draft",
            json={
                "complaint_text": "Streetlight not working in Cidco, Nanded since 4 days.",
                "original_language": "auto",
            },
        )
        assert draft_json.status_code == 200
        d1 = draft_json.json()["draft"]
        assert d1["original_language"] == "en"
        assert d1["suggested_category_id"] == "C009"

        draft_form = client.post(
            "/api/grievances/draft",
            data={
                "complaint_text": "शिवाजी नगर, नांदेड येथे पाणी पुरवठा बंद आहे.",
                "original_language": "auto",
            },
        )
        assert draft_form.status_code == 200
        assert draft_form.json()["draft"]["original_language"] == "mr"

        # 3. Scenario 1: Routine non-sensitive case -> 202 queued -> PROPOSED_RESOLUTION/HUMAN_REVIEW + work-order + 5 spans
        r_data = _submit_and_wait(
            client,
            {
                "complaint_text": "Streetlight not working in Cidco, Nanded since 4 days; pedestrians face darkness.",
                "original_language": "en",
                "confirmed_category_id": "C009",
                "confirmed_taluka": "Nanded",
                "confirmed_locality": "Cidco",
            },
        )
        r_grv = r_data["grievance"]
        assert r_grv["status"] in {"PROPOSED_RESOLUTION", "AUTO_RESOLVED", "HUMAN_REVIEW"}
        if r_grv["status"] in {"PROPOSED_RESOLUTION", "AUTO_RESOLVED"}:
            assert r_grv["resolution_text"]
        assert r_grv["priority_score"] >= 1.0
        assert r_data["langfuse_trace_url"]

        trace_resp = client.get(f"/api/traces/{r_grv['grievance_id']}", headers=officer_headers)
        assert trace_resp.status_code == 200
        trace_spans = trace_resp.json()["spans"]
        assert len(trace_spans) == 5
        assert [s["agent"] for s in trace_spans] == [
            "intake_node",
            "rag_cluster_node",
            "policy_gate_node",
            "sla_predictor_node",
            "action_node",
        ]

        # 4. Scenario 2: Sensitive + Identity-Hiding -> HUMAN_REVIEW + PII masked + block auto-close
        sens_data = _submit_and_wait(
            client,
            {
                "complaint_text": "Confidential domestic violence and threats near Vazirabad, Nanded. Phone 9823009911.",
                "original_language": "en",
                "confirmed_category_id": "C017",
                "confirmed_taluka": "Nanded",
                "confirmed_locality": "Vazirabad",
            },
        )
        s_grv = sens_data["grievance"]
        assert s_grv["sensitive"] is True
        assert s_grv["identity_hiding"] is True
        assert s_grv["status"] == "HUMAN_REVIEW"
        assert "9823009911" not in s_grv["complaint_text"]
        assert s_grv["broad_location_locality"] == "Protected Locality (Identity Hidden)"

        block_resp = client.patch(
            f"/api/grievances/{s_grv['grievance_id']}/status",
            headers=officer_headers,
            json={
                "status": "AUTO_RESOLVED",
                "officer_name": "test_guardrail",
                "ai_auto_closed": True,
            },
        )
        assert block_resp.status_code == 403

        # 5. Scenario 3: Duplicate Cluster + SLA Breach Risk + Escalation Work-Order
        dup1 = _submit_and_wait(
            client,
            {
                "complaint_text": "Main water pipeline burst near Degloor Bus Stand in Degloor wasting drinking water.",
                "original_language": "en",
                "confirmed_category_id": "C003",
                "confirmed_taluka": "Degloor",
                "confirmed_locality": "Degloor Bus Stand",
                "simulated_hours_ago": 96,
            },
        )
        d1_grv = dup1["grievance"]
        assert d1_grv["sla_breach_risk"] is True
        assert d1_grv["status"] == "HUMAN_REVIEW"
        assert any(w["action_type"] == "ESCALATION" for w in dup1["work_orders"])

        dup2 = _submit_and_wait(
            client,
            {
                "complaint_text": "Main water pipeline burst near Degloor Bus Stand in Degloor wasting drinking water.",
                "original_language": "en",
                "confirmed_category_id": "C003",
                "confirmed_taluka": "Degloor",
                "confirmed_locality": "Degloor Bus Stand",
            },
        )
        d2_grv = dup2["grievance"]
        assert d2_grv["grievance_id"] != d1_grv["grievance_id"]
        assert d2_grv["incident_id"] == d1_grv["incident_id"]

        incidents = client.get("/api/incidents", headers=officer_headers)
        assert incidents.status_code == 200
        matched_inc = [
            i for i in incidents.json()["incidents"] if i["incident_id"] == d1_grv["incident_id"]
        ][0]
        assert matched_inc["ticket_count"] >= 2
        assert len(matched_inc["linked_grievances"]) >= 2

        conf_inc = client.patch(
            f"/api/incidents/{d1_grv['incident_id']}/confirm",
            headers=officer_headers,
            json={"status": "CONFIRMED", "officer_name": "Test Officer"},
        )
        assert conf_inc.status_code == 200
        assert conf_inc.json()["incident"]["status"] == "CONFIRMED"

        # 6. Citizen Dispute Loop -> DISPUTED_REOPENED + ESCALATION work-order
        dispute_resp = client.post(
            f"/api/grievances/{r_grv['grievance_id']}/dispute",
            json={"reason": "Streetlight is still not repaired after inspection."},
        )
        assert dispute_resp.status_code == 200
        assert dispute_resp.json()["grievance"]["status"] == "DISPUTED_REOPENED"
        assert dispute_resp.json()["grievance"]["sla_breach_risk"] is True
        assert dispute_resp.json()["escalation_work_order"]["action_type"] == "ESCALATION"

        # 7. Officer Assign, Work-Orders, History RAG, Audit Logs, Analytics
        assign_resp = client.patch(
            f"/api/grievances/{s_grv['grievance_id']}/assign",
            headers=officer_headers,
            json={
                "department_id": "D017",
                "assigned_officer": "Senior WCD Officer",
                "officer_name": "Collector Desk",
            },
        )
        assert assign_resp.status_code == 200
        assert assign_resp.json()["grievance"]["assigned_officer"] == "Senior WCD Officer"

        hist_resp = client.get("/api/grievances/history?q=water+supply", headers=officer_headers)
        assert hist_resp.status_code == 200
        assert hist_resp.json()["count"] >= 1

        logs_resp = client.get("/api/audit-logs", headers=officer_headers)
        assert logs_resp.status_code == 200
        actors = {l["actor"] for l in logs_resp.json()["audit_logs"]}
        assert {"AI_SYSTEM", "HUMAN_OFFICER", "CITIZEN"}.issubset(actors)

        analytics_resp = client.get("/api/analytics", headers=officer_headers)
        assert analytics_resp.status_code == 200
        assert analytics_resp.json()["kpis"]["total_live_grievances"] >= 4
