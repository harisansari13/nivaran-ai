"""Authentication routes: POST /api/auth/login and GET /api/auth/me."""

import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from slowapi.util import get_remote_address
from sqlalchemy.orm import Session

from app.agents.action_agent import record_audit_entry
from app.database import get_db, get_store
from app.security import (
    AuthenticatedUser,
    authenticate_account,
    check_login_lockout,
    clear_login_failures,
    create_access_token,
    get_current_user,
    limiter,
    record_failed_login,
    settings,
)

logger = logging.getLogger("nivaran.auth")

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)
    password: str = Field(..., min_length=1, max_length=128)


@router.post("/login")
@limiter.limit(settings.rate_limit_login)
def login(request: Request, req: LoginRequest, db: Session = Depends(get_db)):
    """Authenticate Officer or Admin credentials and issue a signed HS256 JWT."""
    client_ip = get_remote_address(request) or "unknown"
    normalized_email = req.email.strip().lower()[:120]
    store = get_store(db)

    locked_seconds = check_login_lockout(client_ip, normalized_email)
    if locked_seconds is not None:
        logger.warning("Auth lockout active for email=%s ip=%s retry_after=%ss", normalized_email, client_ip, locked_seconds)
        try:
            record_audit_entry(
                store=store,
                grievance_id=None,
                actor="HUMAN_OFFICER",
                model_or_agent=normalized_email[:80],
                confidence=None,
                tool_or_action="auth_login_locked",
                policy_rule_applied="RBAC_BRUTE_FORCE_LOCKOUT",
                reasoning=f"Temporarily locked repeated failed login attempts for {normalized_email} ({locked_seconds}s).",
            )
        except Exception:
            pass
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many failed login attempts. Please retry in {locked_seconds} seconds.",
            headers={"Retry-After": str(locked_seconds)},
        )

    user = authenticate_account(req.email, req.password)

    if user is None:
        retry_after = record_failed_login(client_ip, normalized_email)
        logger.warning("Auth failed for email=%s ip=%s", normalized_email, client_ip)
        try:
            record_audit_entry(
                store=store,
                grievance_id=None,
                actor="HUMAN_OFFICER",
                model_or_agent=normalized_email[:80],
                confidence=None,
                tool_or_action="auth_login_failed",
                policy_rule_applied="RBAC_AUTH_FAILURE",
                reasoning=f"Rejected login attempt for {normalized_email} with invalid credentials.",
            )
        except Exception:
            pass
        if retry_after is not None:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Too many failed login attempts. Please retry in {retry_after} seconds.",
                headers={"Retry-After": str(retry_after)},
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    clear_login_failures(client_ip, normalized_email)
    token = create_access_token(
        email=user.email,
        role=user.role,
        name=user.name,
        department_id=user.department_id,
    )
    actor_label = "ADMIN" if user.role == "ADMIN" else "HUMAN_OFFICER"
    logger.info("Auth success email=%s role=%s dept=%s", user.email, user.role, user.department_id or "ALL")
    try:
        record_audit_entry(
            store=store,
            grievance_id=None,
            actor=actor_label,
            model_or_agent=f"{user.name} <{user.email}>",
            confidence=None,
            tool_or_action="auth_login_success",
            policy_rule_applied="RBAC_JWT_ISSUED",
            reasoning=f"Authenticated {user.role} session for {user.email} (dept_scope={user.department_id or 'ALL'}).",
        )
    except Exception:
        pass

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "email": user.email,
            "role": user.role,
            "name": user.name,
            "department_id": user.department_id,
        },
    }


@router.get("/me")
def get_me(current_user: AuthenticatedUser = Depends(get_current_user)):
    """Return the authenticated officer or administrator profile."""
    return {
        "email": current_user.email,
        "role": current_user.role,
        "name": current_user.name,
        "department_id": current_user.department_id,
        "user": {
            "email": current_user.email,
            "role": current_user.role,
            "name": current_user.name,
            "department_id": current_user.department_id,
        },
    }
