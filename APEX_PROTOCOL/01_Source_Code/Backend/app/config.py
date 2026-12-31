"""Application configuration loaded from backend/.env."""

from functools import lru_cache
from pathlib import Path
from typing import List

from dotenv import load_dotenv
from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = BASE_DIR / ".env"

# Ensure backend/.env values override any stale shell environment variables
if ENV_FILE.exists():
    load_dotenv(dotenv_path=ENV_FILE, override=True)


class Settings(BaseSettings):
    """Typed environment settings for Supabase, Gemini, Langfuse, security, and guardrails."""

    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "NivaranAI"
    app_env: str = "development"
    cors_origins: str = Field(
        default=(
            "http://localhost:5173,http://127.0.0.1:5173,"
            "http://localhost:5174,http://127.0.0.1:5174,"
            "http://localhost:8080,http://127.0.0.1:8080,"
            "http://localhost:3000,http://127.0.0.1:3000"
        ),
        validation_alias=AliasChoices("CORS_ALLOWED_ORIGINS", "CORS_ORIGINS"),
    )

    # JWT & RBAC Authentication
    jwt_secret_key: str = ""
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 480
    officer_demo_email: str = "officer@nivaran.local"
    officer_demo_password: str = ""
    officer_demo_password_hash: str = ""
    officer_demo_department_id: str = ""
    admin_demo_email: str = "admin@nivaran.local"
    admin_demo_password: str = ""
    admin_demo_password_hash: str = ""

    # Rate Limiting (slowapi) & Redis Cache/Queue
    redis_url: str = ""
    rate_limit_default: str = "500/minute"
    rate_limit_submit: str = "60/minute"
    rate_limit_login: str = "10/minute"
    rate_limit_upload: str = "5/minute"
    login_max_failed_attempts: int = 5
    login_lockout_seconds: int = 60

    # Day 2 Async Queue, Worker, Cache & DB Pool Settings
    worker_concurrency: int = 10
    max_concurrent_ai_jobs: int = 8
    llm_timeout_seconds: float = 20.0
    llm_failure_threshold: int = 3
    llm_circuit_open_seconds: float = 30.0
    worker_max_retries: int = 3
    worker_retry_base_seconds: float = 0.5
    queue_maxsize: int = 20000
    llm_benchmark_mode: str = "false"
    db_pool_size: int = 5
    db_max_overflow: int = 10
    db_pool_recycle: int = 300
    redis_cache_ttl_metadata: int = 300
    redis_cache_ttl_kpis: int = 15
    redis_cache_ttl_gis: int = 30

    # Local fallback DB when Supabase credentials are absent
    database_url: str = f"sqlite:///{(BASE_DIR / 'nivaran_local.db').as_posix()}"
    local_database_path: str = ""

    # Supabase
    supabase_url: str = ""
    supabase_service_key: str = Field(
        default="",
        validation_alias=AliasChoices("SUPABASE_SERVICE_KEY", "SUPABASE_SERVICE_ROLE_KEY"),
    )

    # Google Gemini
    gemini_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("GEMINI_API_KEY", "LLM_API_KEY"),
    )
    gemini_model: str = "gemini-2.5-flash"
    gemini_embedding_model: str = "gemini-embedding-001"

    # Langfuse
    langfuse_public_key: str = ""
    langfuse_secret_key: str = ""
    langfuse_host: str = Field(
        default="https://cloud.langfuse.com",
        validation_alias=AliasChoices("LANGFUSE_HOST", "LANGFUSE_BASE_URL"),
    )
    langfuse_project_id: str = ""

    # Policy & Clustering Guardrails
    confidence_review_threshold: float = 0.85
    cluster_similarity_threshold: float = 0.82
    cluster_window_days: int = 7
    embedding_dim: int = 768

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() == "production"

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [
            o.strip()
            for o in self.cors_origins.split(",")
            if o.strip() and o.strip() != "*"
        ]
        return origins or [
            "http://localhost:5173", "http://127.0.0.1:5173",
            "http://localhost:5174", "http://127.0.0.1:5174",
            "http://localhost:8080", "http://127.0.0.1:8080",
            "http://localhost:3000", "http://127.0.0.1:3000",
        ]

    @property
    def supabase_enabled(self) -> bool:
        return bool(self.supabase_url.strip() and self.supabase_service_key.strip())

    @property
    def gemini_enabled(self) -> bool:
        return bool(self.gemini_api_key and self.gemini_api_key.strip())

    @property
    def langfuse_enabled(self) -> bool:
        return bool(
            self.langfuse_public_key.strip() and self.langfuse_secret_key.strip()
        )

    @property
    def redis_enabled(self) -> bool:
        return bool(self.redis_url and self.redis_url.strip())

    @property
    def is_benchmark_mock(self) -> bool:
        return str(self.llm_benchmark_mode or "").strip().lower() in {"mock", "true", "1", "yes"}


@lru_cache
def get_settings() -> Settings:
    return Settings()


def enforce_production_benchmark_guard() -> None:
    """Fail fast if APP_ENV=production attempts to run with LLM_BENCHMARK_MODE=mock."""
    live_settings = get_settings()
    if live_settings.is_production and live_settings.is_benchmark_mock:
        raise RuntimeError(
            "Security/Deployment Error: LLM_BENCHMARK_MODE=mock cannot be enabled when APP_ENV=production."
        )
