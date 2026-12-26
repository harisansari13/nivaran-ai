"""Authentication routes: POST /api/auth/login and GET /api/auth/me."""

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.agents.action_agent import record_audit_entry
from app.database import get_db, get_store
from app.security import (
    AuthenticatedUser,
    authenticate_account,
    create_access_token,
    get_current_user,
    limiter,
    settings,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)
    password: str = Field(..., min_length=1, max_length=128)


@router.post("/login")
@limiter.limit(settings.rate_limit_login)
def login(request: Request, req: LoginRequest, db: Session = Depends(get_db)):
    """Authenticate Officer or Admin credentials and issue a signed HS256 JWT."""
    user = authenticate_account(req.email, req.password)
    store = get_store(db)

    if user is None:
        try:
            record_audit_entry(
                store=store,
                grievance_id=None,
                actor="HUMAN_OFFICER",
                model_or_agent=req.email.strip().lower()[:80],
                confidence=None,
                tool_or_action="auth_login_failed",
                policy_rule_applied="RBAC_AUTH_FAILURE",
                reasoning="Rejected login attempt with invalid credentials.",
            )
        except Exception:
            pass
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = create_access_token(
        email=user.email,
        role=user.role,
        name=user.name,
        department_id=user.department_id,
    )
    actor_label = "ADMIN" if user.role == "ADMIN" else "HUMAN_OFFICER"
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
        "user": {
            "email": current_user.email,
            "role": current_user.role,
            "name": current_user.name,
            "department_id": current_user.department_id,
        }
    }
