"""Application configuration loaded from environment variables."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed runtime settings for the MONEY TRAIL Intelligence API."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    service_name: str = "intelligence-api"
    service_version: str = "0.1.0"
    environment: str = "development"
    log_level: str = "INFO"

    graph_backend: Literal["auto", "neo4j", "networkx"] = "auto"

    internal_service_token: str = Field(
        default="dev-only-internal-service-token-change-in-prod",
        min_length=8,
    )

    core_api_internal_url: str = "http://core-api:8080"
    database_url: str | None = None
    redis_url: str | None = None
    kafka_bootstrap_servers: str = "kafka:29092"

    neo4j_uri: str = "bolt://neo4j:7687"
    neo4j_user: str = "neo4j"
    neo4j_password: str = "dev_neo4j_change_me"

    ollama_base_url: str = "http://ollama:11434"
    ollama_model: str = "llama3.2:1b"
    ollama_timeout_seconds: int = Field(default=30, ge=1, le=300)

    model_artifacts_dir: str = "/app/artifacts"
    data_dir: str = "/app/data"
    simulation_default_seed: int = 42

    @field_validator("internal_service_token")
    @classmethod
    def validate_internal_service_token(cls, value: str) -> str:
        stripped = value.strip()
        if len(stripped) < 8:
            raise ValueError(
                "INTERNAL_SERVICE_TOKEN must be at least 8 non-whitespace characters"
            )
        return stripped


@lru_cache
def get_settings() -> Settings:
    """Return cached Settings instance (clearable in tests)."""
    return Settings()
