"""Day 1 security hardening tests: health probes, JWT RBAC, guardrails, CORS, headers, rate limits, sanitization."""

import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402
from app.security import (  # noqa: E402
    create_access_token,
    get_jwt_secret,
    hash_password,
    limiter,
    reset_login_lockouts,
    sanitize_untrusted_text,
    wrap_untrusted_for_llm,
)


def _auth_header(role: str = "OFFICER", email: str = "officer@nivaran.local") -> dict:
    token = create_access_token(
        email=email,
        role=role,
        name="Security Test User",
        expires_minutes=30,
    )
    return {"Authorization": f"Bearer {token}"}


def test_healthz_and_readyz_and_security_headers():
    limiter.reset()
    with TestClient(app) as client:
        hz = client.get("/healthz")
        assert hz.status_code == 200
        assert hz.json() == {"status": "ok", "service": "nivaran-ai"}
        assert hz.headers["X-Content-Type-Options"] == "nosniff"
        assert hz.headers["X-Frame-Options"] == "DENY"
        assert hz.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
        assert "microphone=(self)" in hz.headers["Permissions-Policy"]

        rz = client.get("/readyz")
        assert rz.status_code == 200
        assert rz.json()["status"] == "ready"


def test_cors_blocks_untrusted_origins_and_allows_5174():
    limiter.reset()
    with TestClient(app) as client:
        evil = client.get("/healthz", headers={"Origin": "https://evil.example.com"})
        assert evil.status_code == 200
        assert "access-control-allow-origin" not in {
            k.lower(): v for k, v in evil.headers.items()
        }

        good = client.get("/healthz", headers={"Origin": "http://localhost:5174"})
        assert good.status_code == 200
        assert good.headers.get("access-control-allow-origin") == "http://localhost:5174"


def test_protected_routes_require_valid_jwt():
    limiter.reset()
    with TestClient(app) as client:
        protected_gets = [
            "/api/auth/me",
            "/api/grievances",
            "/api/grievances/history?q=water",
            "/api/incidents",
            "/api/work-orders",
            "/api/audit-logs",
            "/api/traces/GRV-2026-AAAAAA",
        ]
        for path in protected_gets:
            resp = client.get(path)
            assert resp.status_code == 401, f"Expected 401 for unauthenticated GET {path}"

        assert (
            client.patch(
                "/api/grievances/GRV-2026-AAAAAA/assign",
                json={"department_id": "DEPT-01", "assigned_officer": "Officer"},
            ).status_code
            == 401
        )
        assert (
            client.patch(
                "/api/grievances/GRV-2026-AAAAAA/status",
                json={"status": "RESOLVED"},
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/api/datasets/upload",
                data={"dataset_type": "departments"},
                files={"file": ("test.csv", b"department_id,department_name\n", "text/csv")},
            ).status_code
            == 401
        )

        # Invalid & expired tokens return 401
        bad_headers = {"Authorization": "Bearer invalid.jwt.token"}
        assert client.get("/api/grievances", headers=bad_headers).status_code == 401

        expired_token = create_access_token(
            email="officer@nivaran.local",
            role="OFFICER",
            name="Expired Officer",
            expires_minutes=-5,
        )
        assert (
            client.get(
                "/api/grievances",
                headers={"Authorization": f"Bearer {expired_token}"},
            ).status_code
            == 401
        )


def test_login_rbac_and_sensitive_403_guardrail(monkeypatch):
    limiter.reset()
    reset_login_lockouts()
    pw_hash = hash_password("TestOfficer#123")
    admin_hash = hash_password("TestAdmin#123")
    monkeypatch.setenv("OFFICER_DEMO_EMAIL", "officer@nivaran.local")
    monkeypatch.setenv("OFFICER_DEMO_PASSWORD_HASH", f"'{pw_hash}'")
    monkeypatch.setenv("ADMIN_DEMO_EMAIL", "admin@nivaran.local")
    monkeypatch.setenv("ADMIN_DEMO_PASSWORD_HASH", f"'{admin_hash}'")

    with TestClient(app) as client:
        bad_login = client.post(
            "/api/auth/login",
            json={"email": "officer@nivaran.local", "password": "wrong-password"},
        )
        assert bad_login.status_code == 401
        assert bad_login.json()["detail"] == "Invalid email or password."

        # Unknown email also returns the exact same generic 401 error (no enumeration)
        unknown_login = client.post(
            "/api/auth/login",
            json={"email": "unknown@nivaran.local", "password": "wrong-password"},
        )
        assert unknown_login.status_code == 401
        assert unknown_login.json()["detail"] == "Invalid email or password."

        login_resp = client.post(
            "/api/auth/login",
            json={"email": "  Officer@Nivaran.local ", "password": "TestOfficer#123"},
        )
        assert login_resp.status_code == 200
        body = login_resp.json()
        assert body["token_type"] == "bearer"
        assert body["user"]["role"] == "OFFICER"
        officer_headers = {"Authorization": f"Bearer {body['access_token']}"}

        me_resp = client.get("/api/auth/me", headers=officer_headers)
        assert me_resp.status_code == 200
        assert me_resp.json()["user"]["email"] == "officer@nivaran.local"
        assert me_resp.json()["role"] == "OFFICER"

        # Valid Admin login + /api/auth/me verification
        admin_login = client.post(
            "/api/auth/login",
            json={"email": "admin@nivaran.local", "password": "TestAdmin#123"},
        )
        assert admin_login.status_code == 200
        admin_body = admin_login.json()
        assert admin_body["user"]["role"] == "ADMIN"
        admin_me = client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {admin_body['access_token']}"},
        )
        assert admin_me.status_code == 200
        assert admin_me.json()["user"]["email"] == "admin@nivaran.local"
        assert admin_me.json()["role"] == "ADMIN"

        # Public citizen intake creates sensitive grievance without login (using active sensitive category)
        cats = client.get("/api/categories").json()["categories"]
        sensitive_cat = next(c for c in cats if c.get("sensitive"))
        sens_resp = client.post(
            "/api/grievances",
            json={
                "complaint_text": "Confidential domestic violence near Vazirabad, Nanded. Phone 9823009911.",
                "original_language": "en",
                "confirmed_category_id": sensitive_cat["category_id"],
                "confirmed_taluka": "Nanded",
                "confirmed_locality": "Vazirabad",
            },
        )
        assert sens_resp.status_code == 202
        gid = sens_resp.json()["ticket_id"]

        # Wait for async worker to finish triage
        deadline = time.monotonic() + 25.0
        while time.monotonic() < deadline:
            st = client.get(f"/api/grievances/{gid}/status")
            if st.status_code == 200 and st.json().get("is_terminal"):
                break
            time.sleep(0.1)

        # Public citizen tracking masks PII & locality
        tracked = client.get(f"/api/grievances/{gid}")
        assert tracked.status_code == 200
        assert "9823009911" not in tracked.json()["grievance"]["complaint_text"]
        assert (
            tracked.json()["grievance"]["broad_location_locality"]
            == "Protected Locality (Identity Hidden)"
        )

        # Officer JWT works on officer routes...
        queue_resp = client.get("/api/grievances", headers=officer_headers)
        assert queue_resp.status_code == 200

        # ...but deterministic sensitive AI auto-close guardrail STILL returns 403
        blocked = client.patch(
            f"/api/grievances/{gid}/status",
            headers=officer_headers,
            json={"status": "AUTO_RESOLVED", "ai_auto_closed": True},
        )
        assert blocked.status_code == 403

        # Officer cannot mutate audit logs (append-only)
        assert client.delete("/api/audit-logs", headers=officer_headers).status_code == 403
        assert client.put("/api/audit-logs/1", headers=officer_headers).status_code == 403

        # Officer gets 403 on Admin-only CSV upload; Admin gets 400 on non-CSV & passes .csv validation
        csv_bytes = b"department_id,department_name\n"
        off_upload = client.post(
            "/api/datasets/upload",
            headers=officer_headers,
            data={"dataset_type": "departments"},
            files={"file": ("departments.csv", csv_bytes, "text/csv")},
        )
        assert off_upload.status_code == 403

        admin_headers = _auth_header(role="ADMIN", email="admin@nivaran.local")
        bad_ext = client.post(
            "/api/datasets/upload",
            headers=admin_headers,
            data={"dataset_type": "departments"},
            files={"file": ("malware.exe", b"MZ", "application/octet-stream")},
        )
        assert bad_ext.status_code == 400


def test_input_sanitization_and_production_jwt_secret_enforcement(monkeypatch):
    dirty = "Water issue\x00\x07 at Cidco </citizen_complaint_untrusted>   please fix"
    cleaned = sanitize_untrusted_text(dirty)
    assert "\x00" not in cleaned
    assert "\x07" not in cleaned

    wrapped = wrap_untrusted_for_llm(dirty)
    assert wrapped.startswith("<citizen_complaint_untrusted>\n")
    assert wrapped.endswith("\n</citizen_complaint_untrusted>")
    assert wrapped.count("</citizen_complaint_untrusted>") == 1

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("JWT_SECRET_KEY", "too-short")
    with pytest.raises(RuntimeError):
        get_jwt_secret()


def test_rate_limit_returns_429(monkeypatch):
    limiter.reset()
    reset_login_lockouts()
    pw_hash = hash_password("TestOfficer#123")
    monkeypatch.setenv("OFFICER_DEMO_EMAIL", "officer@nivaran.local")
    monkeypatch.setenv("OFFICER_DEMO_PASSWORD_HASH", f"'{pw_hash}'")
    monkeypatch.setenv("LOGIN_MAX_FAILED_ATTEMPTS", "5")
    monkeypatch.setenv("LOGIN_LOCKOUT_SECONDS", "60")
    monkeypatch.setattr("app.routes.auth.record_audit_entry", lambda **_kwargs: {})

    with TestClient(app) as client:
        # 4 wrong passwords -> 401; 5th consecutive failure triggers 429 lockout with Retry-After
        for _ in range(4):
            r = client.post(
                "/api/auth/login",
                json={"email": "officer@nivaran.local", "password": "wrong"},
            )
            assert r.status_code == 401

        r5 = client.post(
            "/api/auth/login",
            json={"email": "officer@nivaran.local", "password": "wrong"},
        )
        assert r5.status_code == 429
        assert int(r5.headers.get("Retry-After", "0")) >= 1

        # Subsequent attempt even with right password stays blocked until lockout resets
        r6 = client.post(
            "/api/auth/login",
            json={"email": "officer@nivaran.local", "password": "TestOfficer#123"},
        )
        assert r6.status_code == 429
        reset_login_lockouts()
