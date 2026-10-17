from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configurações vindas de variáveis de ambiente (ver `.env.example`)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+asyncpg://atendepro:atendepro@localhost:5432/atendepro_messaging"
    # Django Core SaaS, acessado só pela API interna.
    core_api_url: str = "http://localhost:8000"
    core_timeout_seconds: float = 5.0
    # Segredo das chamadas entre serviços; precisa ser igual ao INTERNAL_SERVICE_TOKEN do Django.
    internal_service_token: str
    # Chave Fernet que criptografa as credenciais dos canais no banco.
    encryption_key: str
    # Usada para mostrar a URL do webhook de novas contas de canal.
    public_base_url: str = "http://localhost:8001"
    # Redis: fila do worker (arq) e limite de requisições nos webhooks. Vazio desliga o limite
    # (útil em testes); o worker precisa dele.
    redis_url: str = ""
    # Máximo de requisições por minuto em cada URL de webhook.
    webhook_rate_limit_per_minute: int = 600
    # Tempo máximo de cada tentativa de entrega a um canal.
    delivery_timeout_seconds: float = 10.0


@lru_cache
def get_settings() -> Settings:
    # Os campos obrigatórios vêm do ambiente / .env, não daqui.
    return Settings()  # pyright: ignore[reportCallIssue]
