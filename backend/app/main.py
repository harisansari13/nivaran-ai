"""FastAPI entrypoint for NivaranAI: security headers, CORS lockdown, rate limiting, health checks, and routers."""

from contextlib import asynccontextmanager
import logging
from pathlib import Path

logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from slowapi.errors import RateLimitExceeded
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.cache import check_redis_ping, close_async_redis
from app.config import enforce_production_benchmark_guard, get_settings
from app.database import SessionLocal, get_db, get_store, init_db
from app.routes import auth, datasets, ext3_ext7_routes, ext4_media_routes, ext5_ext6_routes, grievances, operations, policy_routes
from app.security import get_jwt_secret, limiter
from app.worker import worker_runtime
from scripts.ingest_csv import ensure_seeded

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Fail loudly on startup if APP_ENV=production and JWT_SECRET_KEY is missing/weak or mock mode active
    get_jwt_secret()
    enforce_production_benchmark_guard()

    init_db()
    if not settings.supabase_enabled:
        db = SessionLocal()
        try:
            ensure_seeded(db)
        finally:
            db.close()

    await worker_runtime.start()
    try:
        yield
    finally:
        await worker_runtime.stop()
        await close_async_redis()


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
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
)

app.include_router(auth.router)
app.include_router(datasets.router)
app.include_router(grievances.router)
app.include_router(operations.router)
app.include_router(ext3_ext7_routes.router)
app.include_router(ext4_media_routes.router)
app.include_router(ext5_ext6_routes.router)
app.include_router(policy_routes.router)

_UPLOADS_DIR = Path(__file__).resolve().parent.parent / "uploads"
_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(_UPLOADS_DIR)), name="uploads")


@app.get("/")
def root():
    """Lightweight root metadata endpoint with zero database or LLM calls."""
    return {
        "service": "NivaranAI API",
        "status": "ok",
        "docs": "/docs",
        "health": "/healthz",
        "ready": "/readyz",
    }


@app.get("/healthz")
def healthz():
    """Fast liveness probe with zero database or LLM calls."""
    return {"status": "ok", "service": "nivaran-ai"}


@app.get("/readyz")
async def readyz(db: Session = Depends(get_db)):
    """Readiness probe verifying database connectivity and truthful Redis reachability."""
    live_settings = get_settings()
    try:
        store = get_store(db)
        if store.using_supabase:
            store.sb.table("department_directory").select("department_id").limit(1).execute()
            backend = "supabase_pgvector"
        else:
            db.execute(text("SELECT 1"))
            backend = "sqlite_local"

        if live_settings.redis_enabled:
            redis_ok = await check_redis_ping(timeout_s=1.0)
            queue_backend = "redis" if redis_ok else "redis_unreachable_fallback"
            probe_status = "ready" if redis_ok else "degraded"
        else:
            redis_ok = False
            queue_backend = "in_process_asyncio"
            probe_status = "ready"

        return {
            "status": probe_status,
            "app_env": live_settings.app_env,
            "database_backend": backend,
            "mode": "benchmark_mock" if live_settings.is_benchmark_mock else "live",
            "mock_blocked_in_production": live_settings.is_production,
            "redis_reachable": redis_ok,
            "queue_backend": queue_backend,
        }
    except Exception as exc:
        return JSONResponse(
            status_code=503,
            content={"status": "not_ready", "detail": str(exc)},
        )


@app.get("/health")
def health_check():
    live_settings = get_settings()
    return {
        "status": "healthy",
        "app": live_settings.app_name,
        "database_backend": "supabase_pgvector" if live_settings.supabase_enabled else "sqlite_local",
        "gemini_enabled": live_settings.gemini_enabled and not live_settings.is_benchmark_mock,
        "langfuse_enabled": live_settings.langfuse_enabled,
        "mode": "benchmark_mock" if live_settings.is_benchmark_mock else "live",
    }
