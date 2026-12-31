"""Security module: JWT auth, bcrypt password hashing, RBAC, rate limiting, and text sanitization."""

import hmac
import logging
import os
import re
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, Optional, Tuple

import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.config import get_settings

logger = logging.getLogger("nivaran.security")

settings = get_settings()

bearer_scheme = HTTPBearer(auto_error=False)

_TRANSIENT_DEV_JWT_SECRET: Optional[str] = None
_ALLOWED_JWT_ALGORITHMS = {"HS256"}
_BCRYPT_PREFIX_RE = re.compile(r"^\$2[aby]\$\d{2}\$")
_GRIEVANCE_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{3,47}$")
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")

_LOGIN_LOCK = threading.Lock()
# Maps (client_ip, normalized_email) -> {"count": int, "window_start": float, "locked_until": float}
_LOGIN_ATTEMPTS: Dict[Tuple[str, str], Dict[str, Any]] = {}
_MAX_LOGIN_TRACKING_ENTRIES = 5000

limiter = Limiter(
    key_func=get_remote_address,
    storage_uri=settings.redis_url.strip() or "memory://",
    default_limits=[settings.rate_limit_default],
)


class AuthenticatedUser(BaseModel):
    """Verified identity extracted strictly from signed JWT claims."""

    email: str
    role: str
    name: str
    department_id: Optional[str] = None


def _strip_outer_quotes(raw: str) -> str:
    val = (raw or "").strip()
    if len(val) >= 2 and val[0] == val[-1] and val[0] in {"'", '"'}:
        return val[1:-1].strip()
    return val


def _env_or_setting(env_key: str, setting_attr: str) -> str:
    env_val = os.environ.get(env_key)
    if env_val is not None:
        return _strip_outer_quotes(env_val)
    return _strip_outer_quotes(str(getattr(get_settings(), setting_attr, "") or ""))


def _get_jwt_algorithm() -> str:
    algo = (_env_or_setting("JWT_ALGORITHM", "jwt_algorithm") or "HS256").upper()
    if algo not in _ALLOWED_JWT_ALGORITHMS:
        raise ValueError(f"Unsupported JWT algorithm '{algo}'. Allowed: {sorted(_ALLOWED_JWT_ALGORITHMS)}")
    return algo


def get_jwt_secret() -> str:
    """Return signing secret; fail loudly in production if missing or < 32 chars."""
    global _TRANSIENT_DEV_JWT_SECRET
    secret = _env_or_setting("JWT_SECRET_KEY", "jwt_secret_key")
    app_env = _env_or_setting("APP_ENV", "app_env").lower() or "development"

    if app_env == "production":
        if len(secret) < 32:
            raise RuntimeError(
                "Security Error: JWT_SECRET_KEY must be set (>= 32 chars) when APP_ENV=production."
            )
        return secret

    if len(secret) >= 32:
        return secret

    if _TRANSIENT_DEV_JWT_SECRET is None:
        _TRANSIENT_DEV_JWT_SECRET = secrets.token_hex(32)
        logger.warning(
            "JWT_SECRET_KEY is missing or <32 chars in %s mode; using transient dev-only secret. "
            "Set JWT_SECRET_KEY in backend/.env for persistent tokens.",
            app_env,
        )
    return _TRANSIENT_DEV_JWT_SECRET


def hash_password(plain_password: str) -> str:
    """Hash a plaintext password using bcrypt (12 rounds)."""
    raw = (plain_password or "").encode("utf-8")
    if not raw or len(raw) > 72:
        raise ValueError("Password must be between 1 and 72 UTF-8 bytes.")
    return bcrypt.hashpw(raw, bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify plaintext password against a bcrypt hash ($2a$/$2b$/$2y$) or plain secret in constant time."""
    cleaned_secret = _strip_outer_quotes(password_hash)
    if not plain_password or not cleaned_secret:
        return False
    if cleaned_secret.startswith(("$2a$", "$2b$", "$2y$")):
        if len(cleaned_secret) != 60 or not _BCRYPT_PREFIX_RE.match(cleaned_secret):
            logger.warning(
                "Invalid bcrypt hash format detected (len=%d, starts_with_$2=%s). "
                "Check backend/.env password hash values.",
                len(cleaned_secret),
                cleaned_secret.startswith("$2"),
            )
            return False
        try:
            raw = plain_password.encode("utf-8")
            if len(raw) > 72:
                return False
            return bcrypt.checkpw(raw, cleaned_secret.encode("utf-8"))
        except Exception as exc:
            logger.warning("bcrypt password verification raised %s: %s", type(exc).__name__, exc)
            return False
    return hmac.compare_digest(plain_password.encode("utf-8"), cleaned_secret.encode("utf-8"))


def _login_limits() -> Tuple[int, int]:
    max_attempts = int(_env_or_setting("LOGIN_MAX_FAILED_ATTEMPTS", "login_max_failed_attempts") or 5)
    lockout_sec = int(_env_or_setting("LOGIN_LOCKOUT_SECONDS", "login_lockout_seconds") or 60)
    return max(1, max_attempts), max(5, lockout_sec)


def reset_login_lockouts() -> None:
    """Clear in-memory brute-force tracking state (used in automated tests)."""
    with _LOGIN_LOCK:
        _LOGIN_ATTEMPTS.clear()


def check_login_lockout(client_ip: str, email: str) -> Optional[int]:
    """Return remaining Retry-After seconds if (client_ip, email) is locked out, else None."""
    key = ((client_ip or "unknown").strip(), (email or "").strip().lower())
    now = time.monotonic()
    with _LOGIN_LOCK:
        entry = _LOGIN_ATTEMPTS.get(key)
        if not entry:
            return None
        locked_until = float(entry.get("locked_until", 0.0))
        if locked_until > now:
            return max(1, int(locked_until - now + 0.999))
        if locked_until > 0.0 and locked_until <= now:
            _LOGIN_ATTEMPTS.pop(key, None)
        return None


def record_failed_login(client_ip: str, email: str) -> Optional[int]:
    """Record a failed login; return Retry-After seconds if lockout threshold was reached."""
    max_attempts, lockout_sec = _login_limits()
    key = ((client_ip or "unknown").strip(), (email or "").strip().lower())
    now = time.monotonic()
    window_sec = max(lockout_sec * 3, 900)
    with _LOGIN_LOCK:
        entry = _LOGIN_ATTEMPTS.get(key)
        if not entry or (now - float(entry.get("window_start", 0.0))) > window_sec:
            entry = {"count": 0, "window_start": now, "locked_until": 0.0}
        entry["count"] = int(entry["count"]) + 1
        if entry["count"] >= max_attempts:
            entry["locked_until"] = now + lockout_sec
            if len(_LOGIN_ATTEMPTS) >= _MAX_LOGIN_TRACKING_ENTRIES:
                _LOGIN_ATTEMPTS.pop(next(iter(_LOGIN_ATTEMPTS)), None)
            _LOGIN_ATTEMPTS[key] = entry
            return lockout_sec
        if len(_LOGIN_ATTEMPTS) >= _MAX_LOGIN_TRACKING_ENTRIES:
            _LOGIN_ATTEMPTS.pop(next(iter(_LOGIN_ATTEMPTS)), None)
        _LOGIN_ATTEMPTS[key] = entry
        return None


def clear_login_failures(client_ip: str, email: str) -> None:
    """Reset failed attempt counter upon successful authentication."""
    key = ((client_ip or "unknown").strip(), (email or "").strip().lower())
    with _LOGIN_LOCK:
        _LOGIN_ATTEMPTS.pop(key, None)


def create_access_token(
    *,
    email: str,
    role: str,
    name: str,
    department_id: Optional[str] = None,
    expires_minutes: Optional[int] = None,
) -> str:
    """Create a signed HS256 JWT with exp, iat, sub, role, and optional department_id claims."""
    now = datetime.now(timezone.utc)
    ttl_min = expires_minutes or int(
        _env_or_setting("JWT_EXPIRE_MINUTES", "jwt_expire_minutes") or 480
    )
    algorithm = _get_jwt_algorithm()
    payload = {
        "sub": email,
        "email": email,
        "role": role,
        "name": name,
        "department_id": (department_id or "").strip() or None,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=ttl_min)).timestamp()),
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm=algorithm)


def decode_access_token(token: str) -> AuthenticatedUser:
    """Decode and validate a signed JWT bearer token."""
    algorithm = _get_jwt_algorithm()
    try:
        payload = jwt.decode(
            token,
            get_jwt_secret(),
            algorithms=[algorithm],
            options={"require": ["exp", "iat", "sub", "role"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has expired.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication credentials.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    email = str(payload.get("email") or payload.get("sub") or "").strip()
    role = str(payload.get("role") or "").strip().upper()
    name = str(payload.get("name") or email).strip()
    dept_id = str(payload.get("department_id") or "").strip() or None
    if not email or role not in {"OFFICER", "ADMIN"}:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token claims.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return AuthenticatedUser(email=email, role=role, name=name, department_id=dept_id)


def authenticate_account(email: str, password: str) -> Optional[AuthenticatedUser]:
    """Authenticate an OFFICER or ADMIN account from configured env password hashes."""
    normalized_email = (email or "").strip().lower()
    if not normalized_email or not password:
        return None

    officer_secret = (
        _env_or_setting("OFFICER_DEMO_PASSWORD_HASH", "officer_demo_password_hash")
        or _env_or_setting("OFFICER_DEMO_PASSWORD", "officer_demo_password")
    )
    admin_secret = (
        _env_or_setting("ADMIN_DEMO_PASSWORD_HASH", "admin_demo_password_hash")
        or _env_or_setting("ADMIN_DEMO_PASSWORD", "admin_demo_password")
    )
    officer_dept = _env_or_setting("OFFICER_DEMO_DEPARTMENT_ID", "officer_demo_department_id") or None
    accounts = [
        (
            _env_or_setting("OFFICER_DEMO_EMAIL", "officer_demo_email").lower(),
            officer_secret,
            "OFFICER",
            "District Review Officer",
            officer_dept,
        ),
        (
            _env_or_setting("ADMIN_DEMO_EMAIL", "admin_demo_email").lower(),
            admin_secret,
            "ADMIN",
            "System Administrator",
            None,
        ),
    ]

    for acct_email, acct_hash, role, display_name, dept_id in accounts:
        if acct_email and acct_hash and secrets.compare_digest(normalized_email, acct_email):
            if verify_password(password, acct_hash):
                return AuthenticatedUser(
                    email=acct_email,
                    role=role,
                    name=display_name,
                    department_id=dept_id,
                )
    return None


def enforce_department_scope(user: AuthenticatedUser, target_department_id: Optional[str]) -> None:
    """Block a department-scoped OFFICER from accessing or mutating another department's tickets."""
    if user.role.upper() == "ADMIN" or not user.department_id:
        return
    if (target_department_id or "").strip() != user.department_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Department RBAC: Your session is scoped to department '{user.department_id}'.",
        )


def filter_grievances_for_user(
    user: AuthenticatedUser, rows: list[Dict[str, Any]]
) -> list[Dict[str, Any]]:
    """Scope grievance list to user.department_id for dept-scoped OFFICER; ADMIN/nodal sees all."""
    if user.role.upper() == "ADMIN" or not user.department_id:
        return rows
    return [r for r in rows if (r.get("department_id") or "").strip() == user.department_id]


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> AuthenticatedUser:
    """FastAPI dependency requiring a valid Bearer JWT."""
    if not credentials or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return decode_access_token(credentials.credentials)


def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> Optional[AuthenticatedUser]:
    """FastAPI dependency returning AuthenticatedUser if Bearer token is valid, else None."""
    if not credentials or not credentials.credentials:
        return None
    if credentials.scheme.lower() != "bearer":
        return None
    try:
        return decode_access_token(credentials.credentials)
    except HTTPException:
        return None


def require_roles(*allowed_roles: str) -> Callable[[AuthenticatedUser], AuthenticatedUser]:
    """Dependency factory enforcing RBAC role membership."""
    normalized = {r.upper() for r in allowed_roles}

    def _checker(user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
        if user.role.upper() not in normalized:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions for this action.",
            )
        return user

    return _checker


def sanitize_untrusted_text(text: str, max_length: int = 4000) -> str:
    """Strip control/null bytes and bound length on untrusted citizen/search text."""
    cleaned = _CONTROL_CHARS_RE.sub("", text or "")
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned).strip()
    if len(cleaned) > max_length:
        cleaned = cleaned[:max_length].rstrip()
    return cleaned


def wrap_untrusted_for_llm(text: str, max_length: int = 4000) -> str:
    """Delimit untrusted citizen input cleanly to resist prompt injection in LLM prompts."""
    safe_text = sanitize_untrusted_text(text, max_length=max_length)
    safe_text = safe_text.replace("</citizen_complaint_untrusted>", "")
    return f"<citizen_complaint_untrusted>\n{safe_text}\n</citizen_complaint_untrusted>"


def validate_grievance_id(grievance_id: str) -> str:
    """Validate reference ID format before DB lookup."""
    gid = (grievance_id or "").strip()
    if not _GRIEVANCE_ID_PATTERN.match(gid):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid grievance reference ID format.",
        )
    return gid
