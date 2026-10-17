"""Entrega da fila de saída: sucesso, nova tentativa, falha definitiva e log de tentativas."""

import hashlib
import hmac
import json
from datetime import UTC, datetime

import httpx
from sqlalchemy import select

from app.conversations.models import DeliveryStatus, Message
from app.conversations.service import upsert_conversation
from app.delivery.service import MAX_ATTEMPTS, deliver_due, queue_message
from app.integration_logs.models import DeliveryAttempt
from tests.conftest import SECRET


async def queued(session, account, text="Olá"):
    conversation = await upsert_conversation(session, account, "5511987654321", "Ana")
    message = queue_message(conversation=conversation, text=text, kind="confirmation_request", meta={})
    session.add(message)
    await session.commit()
    return message


def transport(status_code, seen=None):
    def handler(request: httpx.Request):
        if seen is not None:
            seen.append(request)
        return httpx.Response(status_code)

    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


async def test_delivered_message_is_signed_and_logged(session, make_account):
    account = await make_account(outbound_url="https://chat.example/out")
    message = await queued(session, account)
    seen = []

    result = await deliver_due(session, transport(200, seen))

    assert result.sent == 1
    request = seen[0]
    body = request.content
    assert json.loads(body) == {"message_id": str(message.id), "to": "5511987654321", "text": "Olá"}
    expected = "sha256=" + hmac.new(SECRET.encode(), body, hashlib.sha256).hexdigest()
    assert request.headers["X-Signature"] == expected
    await session.refresh(message)
    assert message.status == DeliveryStatus.SENT and message.sent_at is not None
    attempt = await session.scalar(select(DeliveryAttempt))
    assert attempt is not None and attempt.success and attempt.attempt == 1


async def test_temporary_failures_retry_until_they_give_up(session, make_account):
    account = await make_account(outbound_url="https://chat.example/out")
    message = await queued(session, account)

    assert (await deliver_due(session, transport(503))).retrying == 1
    await session.refresh(message)
    assert message.status == DeliveryStatus.QUEUED
    assert message.next_attempt_at is not None and message.next_attempt_at > datetime.now(UTC)
    # Antes da hora marcada, a mensagem não é tentada de novo.
    assert (await deliver_due(session, transport(503))).retrying == 0

    for _ in range(MAX_ATTEMPTS - 1):
        message.next_attempt_at = datetime.now(UTC)
        await session.commit()
        await deliver_due(session, transport(503))
        await session.refresh(message)
    assert message.status == DeliveryStatus.FAILED and message.attempts == MAX_ATTEMPTS
    attempts = (await session.scalars(select(DeliveryAttempt))).all()
    assert len(attempts) == MAX_ATTEMPTS and all(a.status_code == 503 for a in attempts)


async def test_permanent_failures_stop_right_away(session, make_account):
    refused = await make_account(outbound_url="https://chat.example/out")
    no_exit = await make_account()
    first = await queued(session, refused)
    second = await queued(session, no_exit)

    result = await deliver_due(session, transport(400))

    assert result.failed == 2
    for message in (first, second):
        await session.refresh(message)
        assert message.status == DeliveryStatus.UNDELIVERABLE and message.next_attempt_at is None
    stored = await session.scalar(select(Message).where(Message.id == second.id))
    assert stored is not None and (stored.last_error or "").startswith("Conta sem")
