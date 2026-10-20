"""Entrega das mensagens de saída (padrão outbox).

Quem quer enviar algo só grava a mensagem com `status=queued`; o worker chama
`deliver_due` periodicamente. Assim, uma mensagem nunca se perde porque o canal
estava fora do ar no momento, e cada tentativa fica registrada em
`delivery_attempts` (os logs de integração).
"""

import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.channels.base import DeliveryError, NotDeliverable, OutboundMessage
from app.channels.models import ChannelAccount
from app.channels.registry import get_adapter
from app.conversations.models import Conversation, DeliveryStatus, Message
from app.integration_logs.models import DeliveryAttempt

logger = logging.getLogger(__name__)

# Espera antes de cada nova tentativa; depois da última, a mensagem fica como `failed`.
RETRY_DELAYS = (timedelta(minutes=1), timedelta(minutes=5), timedelta(minutes=15), timedelta(hours=1))
MAX_ATTEMPTS = len(RETRY_DELAYS) + 1


@dataclass
class DeliveryResult:
    sent: int = 0
    retrying: int = 0
    failed: int = 0


def queue_message(*, conversation: Conversation, text: str, kind: str, meta: dict) -> Message:
    """Uma mensagem de saída pronta para o worker entregar (adicione-a à sessão)."""
    message_id = uuid.uuid4()
    now = datetime.now(UTC)
    # A conversa sobe na lista do painel também quando quem fala é o estabelecimento.
    conversation.last_message_at = now
    return Message(
        id=message_id,
        # O id externo da saída é o nosso: o canal genérico não devolve um.
        external_id=f"out-{message_id}",
        tenant_id=conversation.tenant_id,
        conversation_id=conversation.id,
        direction="outbound",
        content_type="text",
        text=text,
        kind=kind,
        meta=meta,
        status=DeliveryStatus.QUEUED,
        next_attempt_at=now,
        attempts=0,
    )


async def deliver_due(session: AsyncSession, http: httpx.AsyncClient, *, limit: int = 50) -> DeliveryResult:
    """Tenta entregar as mensagens vencidas da fila. Seguro com vários workers ao mesmo tempo."""
    result = DeliveryResult()
    now = datetime.now(UTC)
    rows = await session.execute(
        select(Message, Conversation, ChannelAccount)
        .join(Conversation, Message.conversation_id == Conversation.id)
        .join(ChannelAccount, Conversation.channel_account_id == ChannelAccount.id)
        .where(Message.status == DeliveryStatus.QUEUED, Message.next_attempt_at <= now)
        .order_by(Message.next_attempt_at)
        .limit(limit)
        # Cada worker pega mensagens diferentes; ninguém entrega a mesma duas vezes.
        .with_for_update(of=Message, skip_locked=True)
    )
    for message, conversation, account in rows.tuples():
        await _deliver_one(session, http, message, conversation, account, result)
    await session.commit()
    return result


async def _deliver_one(session, http, message, conversation, account, result):
    message.attempts += 1
    adapter = get_adapter(account.channel)
    error: DeliveryError | None = None
    try:
        if adapter is None or not account.is_active:
            raise NotDeliverable(f"Canal '{account.channel}' indisponível para envio.")
        await adapter.send(
            http,
            account,
            OutboundMessage(message_id=str(message.id), to=conversation.contact_external_id, text=message.text or ""),
        )
    except DeliveryError as exc:
        error = exc

    session.add(
        DeliveryAttempt(
            tenant_id=message.tenant_id,
            message_id=message.id,
            attempt=message.attempts,
            success=error is None,
            status_code=error.status_code if error else None,
            error=str(error) if error else None,
        )
    )
    now = datetime.now(UTC)
    if error is None:
        message.status, message.sent_at, message.next_attempt_at, message.last_error = (
            DeliveryStatus.SENT,
            now,
            None,
            None,
        )
        result.sent += 1
    elif isinstance(error, NotDeliverable) or message.attempts >= MAX_ATTEMPTS:
        message.status = DeliveryStatus.UNDELIVERABLE if isinstance(error, NotDeliverable) else DeliveryStatus.FAILED
        message.next_attempt_at, message.last_error = None, str(error)
        result.failed += 1
        logger.warning("Message %s not delivered: %s", message.id, error)
    else:
        message.next_attempt_at = now + RETRY_DELAYS[message.attempts - 1]
        message.last_error = str(error)
        result.retrying += 1
