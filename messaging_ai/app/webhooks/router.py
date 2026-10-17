from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select

from app.channels.base import InvalidPayload
from app.channels.models import ChannelAccount
from app.channels.registry import get_adapter
from app.core_client import CoreDep
from app.db import SessionDep
from app.webhooks.service import ingest_events

router = APIRouter(tags=["webhooks"])


class WebhookResponse(BaseModel):
    received: int
    duplicates: int
    failed: int


@router.post("/webhooks/{webhook_key}", response_model=WebhookResponse)
async def receive_webhook(
    webhook_key: str,
    request: Request,
    session: SessionDep,
    core: CoreDep,
):
    # Limite por URL antes de qualquer consulta ao banco: protege também contra chaves inventadas.
    if not await request.app.state.webhook_limiter.allow(f"webhook:{webhook_key}"):
        raise HTTPException(status_code=429, detail="Muitas requisições. Tente de novo em instantes.")
    # A empresa vem da conta por trás da chave na URL, nunca do payload.
    account = await session.scalar(
        select(ChannelAccount).where(ChannelAccount.webhook_key == webhook_key, ChannelAccount.is_active)
    )
    if account is None:
        raise HTTPException(status_code=404)
    adapter = get_adapter(account.channel)
    if adapter is None:
        raise HTTPException(status_code=501, detail=f"Canal '{account.channel}' ainda não suportado.")

    body = await request.body()
    if not adapter.verify_signature(body, request.headers, account.webhook_secret):
        raise HTTPException(status_code=401, detail="Assinatura inválida.")
    try:
        events = adapter.parse(body)
    except InvalidPayload as exc:
        raise HTTPException(status_code=400, detail="Payload inválido.") from exc

    result = await ingest_events(session, core, account, adapter, events)
    return WebhookResponse(received=result.received, duplicates=result.duplicates, failed=result.failed)
