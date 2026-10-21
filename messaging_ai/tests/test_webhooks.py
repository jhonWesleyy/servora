import uuid

from sqlalchemy import func, select, text

from app.channels.models import Channel
from app.conversations.models import Conversation, Message
from app.integration_logs.models import WebhookEvent
from tests.conftest import SECRET, signed


def message_event(event_id="evt-1", message_id="wamid-1", phone="+55 (11) 98765-4321", text="Oi"):
    return {
        "event_id": event_id,
        "message": {
            "id": message_id,
            "from": phone,
            "from_name": "Ana",
            "text": text,
            "timestamp": "2026-09-22T10:00:00-03:00",
        },
    }


async def post(client, account, payload, secret=SECRET):
    body, headers = signed(payload, secret)
    return await client.post(f"/webhooks/{account.webhook_key}", content=body, headers=headers)


async def count(session, model):
    return await session.scalar(select(func.count()).select_from(model))


async def test_health(client):
    response = await client.get("/health")
    assert response.json() == {"status": "ok"}


async def test_message_creates_conversation_in_the_accounts_tenant(client, session, account, core):
    response = await post(client, account, message_event())
    assert response.status_code == 200
    assert response.json() == {"received": 1, "duplicates": 0, "failed": 0}

    conversation = await session.scalar(select(Conversation))
    assert conversation.tenant_id == account.tenant_id
    assert conversation.contact_external_id == "5511987654321"
    assert conversation.customer_id == core.customer_id
    assert core.calls == [
        {"tenant_id": account.tenant_id, "phone": "5511987654321", "name": "Ana", "channel": "generic"}
    ]

    message = await session.scalar(select(Message))
    assert (message.tenant_id, message.text, message.direction) == (account.tenant_id, "Oi", "inbound")
    event = await session.scalar(select(WebhookEvent))
    assert event.status == "processed"


async def test_payload_cannot_choose_the_tenant(client, session, account):
    payload = message_event() | {"tenant_id": str(uuid.uuid4())}
    assert (await post(client, account, payload)).status_code == 200
    assert (await session.scalar(select(Conversation))).tenant_id == account.tenant_id


async def test_duplicate_event_is_ingested_once(client, session, account):
    await post(client, account, message_event())
    response = await post(client, account, message_event())
    assert response.json() == {"received": 0, "duplicates": 1, "failed": 0}
    assert await count(session, Message) == 1


async def test_next_messages_reuse_conversation_and_customer(client, session, account, core):
    await post(client, account, message_event())
    await post(
        client, account, message_event(event_id="evt-2", message_id="wamid-2", text="Fazem instalação de split?")
    )
    assert await count(session, Conversation) == 1
    assert await count(session, Message) == 2
    assert len(core.calls) == 1


async def test_core_outage_does_not_lose_the_message(client, session, account, core):
    core.fail = True
    response = await post(client, account, message_event())
    assert response.json()["received"] == 1
    conversation = await session.scalar(select(Conversation))
    assert conversation.customer_id is None
    assert await count(session, Message) == 1

    # The next message retries the link.
    core.fail = False
    await post(client, account, message_event(event_id="evt-2", message_id="wamid-2"))
    await session.refresh(conversation)
    assert conversation.customer_id == core.customer_id


async def test_bad_signature_is_rejected_and_nothing_is_stored(client, session, account):
    response = await post(client, account, message_event(), secret="outro")
    assert response.status_code == 401
    assert await count(session, WebhookEvent) == 0


async def test_unknown_or_inactive_account_is_404(client, make_account):
    inactive = await make_account(is_active=False)
    body, headers = signed(message_event())
    assert (await client.post("/webhooks/nao-existe", content=body, headers=headers)).status_code == 404
    assert (await client.post(f"/webhooks/{inactive.webhook_key}", content=body, headers=headers)).status_code == 404


async def test_invalid_payload_is_400(client, account):
    assert (await post(client, account, {"event_id": "x", "message": {"id": "1"}})).status_code == 400


async def test_event_without_message_is_logged_as_ignored(client, session, account):
    response = await post(client, account, {"event_id": "receipt-1"})
    assert response.json()["received"] == 1
    assert (await session.scalar(select(WebhookEvent))).status == "ignored"
    assert await count(session, Conversation) == 0


async def test_unsupported_channel_is_501(client, make_account):
    whatsapp = await make_account(channel=Channel.WHATSAPP)
    assert (await post(client, whatsapp, message_event())).status_code == 501


async def test_webhook_secret_is_encrypted_at_rest(session, account):
    raw = await session.scalar(text("SELECT webhook_secret FROM channel_accounts"))
    assert raw != SECRET
    assert SECRET not in raw
