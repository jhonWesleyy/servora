"""Automação de confirmação: pedido na fila, resposta do cliente e escolha do canal."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.automations.confirmations import describe_when, parse_reply, request_confirmations
from app.channels.models import Channel
from app.conversations.models import Conversation, DeliveryStatus, Message, MessageKind
from app.core_client import ConfirmationClosed, CoreError, DueConfirmation
from tests.test_webhooks import message_event, post


def due(tenant_id, **overrides):
    values = {
        "tenant_id": tenant_id,
        "appointment_id": uuid.uuid4(),
        "customer_id": uuid.uuid4(),
        "customer_name": "Ana Souza",
        "phone": "5511987654321",
        "consents": {},
        "business_name": "Alfa Climatização",
        "timezone": "America/Sao_Paulo",
        "service": "Limpeza de split",
        "professional": "Carlos",
        "starts_at": datetime(2026, 10, 23, 17, 0, tzinfo=UTC),  # sexta, 14:00 em São Paulo
        "confirmation_url": "http://localhost:5173/confirmar/abc",
    }
    return DueConfirmation(**{**values, **overrides})


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Sim", "confirm"),
        ("sim, obrigado!", "confirm"),
        ("1", "confirm"),
        ("NÃO posso", "cancel"),
        ("nao", "cancel"),
        ("2", "cancel"),
        ("Oi, tudo bem?", None),
        ("", None),
        ("👍", None),
    ],
)
def test_parse_reply(text, expected):
    assert parse_reply(text) == expected


def test_describe_when_uses_the_business_timezone():
    assert (
        describe_when(datetime(2026, 10, 23, 17, 0, tzinfo=UTC), "America/Sao_Paulo") == "sexta-feira, 23/10, às 14:00"
    )


async def test_request_is_queued_in_the_customers_conversation(session, core, make_account):
    account = await make_account()
    item = due(account.tenant_id)
    core.confirmations.due = [item]

    result = await request_confirmations(session, core)

    assert result.queued == 1
    message = await session.scalar(select(Message).where(Message.kind == MessageKind.CONFIRMATION_REQUEST))
    assert message is not None and message.status == DeliveryStatus.QUEUED
    assert message.meta == {"appointment_id": str(item.appointment_id), "answered": False}
    assert "sexta-feira, 23/10, às 14:00" in (message.text or "") and item.confirmation_url in (message.text or "")
    conversation = await session.get(Conversation, message.conversation_id)
    assert conversation is not None and conversation.customer_id == item.customer_id


async def test_requests_are_skipped_without_channel_phone_or_consent(session, core, make_account):
    whatsapp = await make_account(channel=Channel.WHATSAPP)
    core.confirmations.due = [
        due(uuid.uuid4()),  # empresa sem conta de canal
        due(whatsapp.tenant_id, phone=""),
        due(whatsapp.tenant_id),  # WhatsApp sem consentimento registrado (LGPD)
    ]
    result = await request_confirmations(session, core)
    assert result.queued == 0
    assert result.skipped == {"no_channel": 1, "no_phone": 1, "no_consent": 1}

    core.confirmations.due = [due(whatsapp.tenant_id, consents={"whatsapp": True})]
    assert (await request_confirmations(session, core)).queued == 1


async def test_core_down_postpones_requests(session, core):
    core.confirmations.fail = True
    assert (await request_confirmations(session, core)).queued == 0


async def _pending_request(session, core, account):
    item = due(account.tenant_id, phone="5511987654321")
    core.confirmations.due = [item]
    await request_confirmations(session, core)
    return item


async def test_reply_sim_confirms_through_the_core_and_answers(client, session, core, account):
    item = await _pending_request(session, core, account)

    await post(client, account, message_event(text="Sim!"))
    # O provedor reenviou a mesma mensagem: não pode confirmar duas vezes.
    await post(client, account, message_event(text="Sim!"))

    assert core.confirmations.responses == [
        {
            "tenant_id": account.tenant_id,
            "appointment_id": str(item.appointment_id),
            "response": "confirm",
            "channel": "generic",
        }
    ]
    session.expire_all()
    request = await session.scalar(select(Message).where(Message.kind == MessageKind.CONFIRMATION_REQUEST))
    assert request is not None and request.meta["answered"] is True
    reply = await session.scalar(select(Message).where(Message.kind == MessageKind.CONFIRMATION_REPLY))
    assert reply is not None and "confirmada" in (reply.text or "")


async def test_reply_to_a_closed_appointment_gets_an_explanation(client, session, core, account):
    await _pending_request(session, core, account)
    core.confirmations.answer = ConfirmationClosed("já começou")
    await post(client, account, message_event(text="não"))
    reply = await session.scalar(select(Message).where(Message.kind == MessageKind.CONFIRMATION_REPLY))
    assert reply is not None and "não pode mais ser alterada" in (reply.text or "")


async def test_reply_while_core_is_down_keeps_the_request_open(client, session, core, account):
    await _pending_request(session, core, account)
    core.confirmations.answer = CoreError("down")
    await post(client, account, message_event(text="sim"))
    session.expire_all()
    request = await session.scalar(select(Message).where(Message.kind == MessageKind.CONFIRMATION_REQUEST))
    assert request is not None and request.meta["answered"] is False
    assert await session.scalar(select(Message).where(Message.kind == MessageKind.CONFIRMATION_REPLY)) is None


async def test_old_or_unrelated_messages_are_not_answers(client, session, core, account):
    await _pending_request(session, core, account)
    request = await session.scalar(select(Message).where(Message.kind == MessageKind.CONFIRMATION_REQUEST))
    assert request is not None
    request.created_at = datetime.now(UTC) - timedelta(days=3)
    await session.commit()
    await post(client, account, message_event(text="sim"))
    assert core.confirmations.responses == []
