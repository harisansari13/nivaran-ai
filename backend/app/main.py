"""FastAPI entrypoint for NivaranAI: CORS, startup DB seeding, routers, and /health."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.database import SessionLocal, init_db
from app.routes import datasets, grievances, operations
from scripts.ingest_csv import ensure_seeded

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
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
        "deterministic policy guardrails, and Langfuse observability."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

allowed_origins = list(
    dict.fromkeys(
        [
            *settings.cors_origin_list,
            "http://localhost:5174",
            "http://127.0.0.1:5174",
        ]
    )
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(datasets.router)
app.include_router(grievances.router)
app.include_router(operations.router)


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "app": settings.app_name,
        "database_backend": "supabase_pgvector" if settings.supabase_enabled else "sqlite_local",
        "gemini_enabled": settings.gemini_enabled,
        "langfuse_enabled": settings.langfuse_enabled,
    }
