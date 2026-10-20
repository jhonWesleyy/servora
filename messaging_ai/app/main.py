from contextlib import asynccontextmanager

from fastapi import FastAPI
from redis.asyncio import Redis
from sqlalchemy import text

from app.config import get_settings
from app.core_client import build_core_http
from app.db import SessionDep, engine
from app.internal.conversations import router as internal_conversations_router
from app.ratelimit import RateLimiter
from app.webhooks.router import router as webhooks_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    app.state.core_http = build_core_http(
        settings.core_api_url, settings.internal_service_token, settings.core_timeout_seconds
    )
    redis = Redis.from_url(settings.redis_url) if settings.redis_url else None
    app.state.webhook_limiter = RateLimiter(redis, settings.webhook_rate_limit_per_minute)
    yield
    await app.state.core_http.aclose()
    if redis is not None:
        await redis.aclose()
    await engine.dispose()


app = FastAPI(title="AtendePro Messaging & AI", lifespan=lifespan)
# Sem Redis até o lifespan rodar (e nos testes, que não o executam): limite desligado.
app.state.webhook_limiter = RateLimiter(None, get_settings().webhook_rate_limit_per_minute)
app.include_router(webhooks_router)
app.include_router(internal_conversations_router)


@app.get("/health", tags=["ops"])
async def health(session: SessionDep):
    await session.execute(text("SELECT 1"))
    return {"status": "ok"}
