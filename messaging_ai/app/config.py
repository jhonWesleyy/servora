from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Environment-driven settings (see `.env.example`)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+asyncpg://atendepro:atendepro@localhost:5432/atendepro_messaging"
    # Django Core SaaS, reached only through its internal API.
    core_api_url: str = "http://localhost:8000"
    core_timeout_seconds: float = 5.0
    # Shared secret for service-to-service calls; must match Django's INTERNAL_SERVICE_TOKEN.
    internal_service_token: str
    # Fernet key used to encrypt channel credentials at rest.
    encryption_key: str
    # Used to print webhook URLs for new channel accounts.
    public_base_url: str = "http://localhost:8001"


@lru_cache
def get_settings() -> Settings:
    # Required fields are read from the environment / .env, not passed here.
    return Settings()  # pyright: ignore[reportCallIssue]
