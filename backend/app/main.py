"""FastAPI entrypoint for NivaranAI: security headers, CORS lockdown, rate limiting, health checks, and routers."""

from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import SessionLocal, get_db, get_store, init_db
from app.routes import auth, datasets, grievances, operations
from app.security import get_jwt_secret, limiter
from scripts.ingest_csv import ensure_seeded

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Fail loudly on startup if APP_ENV=production and JWT_SECRET_KEY is missing/weak
    get_jwt_secret()

    if not settings.supabase_enabled:
        init_db()
        db = SessionLocal()
        try:
            ensure_seeded(db)
        finally:
            db.close()
    yield


app = FastAPI(
    title="NivaranAI — Agentic Civic Grievance Redressal API",
    description=(
        "HackFusion 4.0 prototype powered by FastAPI, LangGraph 5-agent workflow, "
        "Supabase pgvector / SQLAlchemy, Gemini 2.5 Flash & text-embedding-004, "
        "deterministic policy guardrails, RBAC security, and Langfuse observability."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

app.state.limiter = limiter


@app.exception_handler(RateLimitExceeded)
async def rate_limit_handler(_request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        status_code=429,
        content={
            "detail": f"Rate limit exceeded ({exc.detail}). Please retry shortly.",
            "error": "too_many_requests",
        },
    )


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "geolocation=(), camera=(), microphone=(self)"
    if settings.is_production:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


allowed_origins = list(dict.fromkeys(settings.cors_origin_list))

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(auth.router)
app.include_router(datasets.router)
app.include_router(grievances.router)
app.include_router(operations.router)


@app.get("/healthz")
def healthz():
    """Fast liveness probe with zero database or LLM calls."""
    return {"status": "ok", "service": "nivaran-ai"}


@app.get("/readyz")
def readyz(db: Session = Depends(get_db)):
    """Readiness probe verifying database connectivity (returns 503 if unreachable)."""
    try:
        store = get_store(db)
        if store.using_supabase:
            store.sb.table("department_directory").select("department_id").limit(1).execute()
            backend = "supabase_pgvector"
        else:
            db.execute(text("SELECT 1"))
            backend = "sqlite_local"
        return {"status": "ready", "database_backend": backend}
    except Exception as exc:
        return JSONResponse(
            status_code=503,
            content={"status": "not_ready", "detail": str(exc)},
        )


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "app": settings.app_name,
        "database_backend": "supabase_pgvector" if settings.supabase_enabled else "sqlite_local",
        "gemini_enabled": settings.gemini_enabled,
        "langfuse_enabled": settings.langfuse_enabled,
    }
