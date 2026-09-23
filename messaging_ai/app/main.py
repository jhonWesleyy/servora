from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy import text

from app.config import get_settings
from app.core_client import build_core_http
from app.db import SessionDep, engine
from app.webhooks.router import router as webhooks_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    app.state.core_http = build_core_http(
        settings.core_api_url, settings.internal_service_token, settings.core_timeout_seconds
    )
    yield
    await app.state.core_http.aclose()
    await engine.dispose()


app = FastAPI(title="AtendePro Messaging & AI", lifespan=lifespan)
app.include_router(webhooks_router)


@app.get("/health", tags=["ops"])
async def health(session: SessionDep):
    await session.execute(text("SELECT 1"))
    return {"status": "ok"}
