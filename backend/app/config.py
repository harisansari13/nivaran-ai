"""Application configuration loaded from backend/.env."""

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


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
        default="http://localhost:5174,http://127.0.0.1:5174",
        validation_alias=AliasChoices("CORS_ALLOWED_ORIGINS", "CORS_ORIGINS"),
    )

    # JWT & RBAC Authentication
    jwt_secret_key: str = ""
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 480
    officer_demo_email: str = "officer@nivaran.local"
    officer_demo_password_hash: str = ""
    admin_demo_email: str = "admin@nivaran.local"
    admin_demo_password_hash: str = ""

    # Rate Limiting (slowapi)
    redis_url: str = ""
    rate_limit_default: str = "120/minute"
    rate_limit_submit: str = "15/minute"
    rate_limit_login: str = "10/minute"
    rate_limit_upload: str = "5/minute"

    # Local fallback DB when Supabase credentials are absent
    database_url: str = f"sqlite:///{(BASE_DIR / 'nivaran_local.db').as_posix()}"

    # Supabase
    supabase_url: str = ""
    supabase_service_key: str = Field(
        default="",
        validation_alias=AliasChoices("SUPABASE_SERVICE_KEY", "SUPABASE_SERVICE_ROLE_KEY"),
    )

    # Google Gemini
    gemini_api_key: str = ""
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
        return origins or ["http://localhost:5174", "http://127.0.0.1:5174"]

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


@lru_cache
def get_settings() -> Settings:
    return Settings()
