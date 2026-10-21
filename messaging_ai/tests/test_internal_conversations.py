"""API interna de conversas (chat interno do painel): autenticação, isolamento por empresa,
lista com não lidas, histórico, resposta pela fila de saída, leitura e encerramento."""

import uuid

from sqlalchemy import select

from app.conversations.models import DeliveryStatus, Message, MessageKind
from tests.test_webhooks import message_event, post

AUTH = {"Authorization": "Bearer token-de-teste"}


async def incoming(client, account, phone="5511987654321", text="Oi", n=1):
    await post(
        client,
        account,
        message_event(event_id=f"e-{uuid.uuid4()}", message_id=f"m-{uuid.uuid4()}", phone=phone, text=text),
    )


async def test_requires_the_service_token(client, account):
    response = await client.get("/internal/v1/conversations", params={"tenant_id": str(account.tenant_id)})
    assert response.status_code == 403


async def test_lists_only_the_tenants_conversations_with_unread_and_preview(client, make_account):
    mine = await make_account()
    other = await make_account()
    await incoming(client, mine, phone="5511900000001", text="Primeira")
    await incoming(client, mine, phone="5511900000002", text="Segunda")
    await incoming(client, other, phone="5511900000003", text="De outra empresa")

    page = (
        await client.get("/internal/v1/conversations", params={"tenant_id": str(mine.tenant_id)}, headers=AUTH)
    ).json()
    assert page["count"] == 2
    assert [c["last_message_text"] for c in page["results"]] == ["Segunda", "Primeira"]
    assert all(c["unread"] and c["channel"] == "generic" for c in page["results"])

    by_phone = await client.get(
        "/internal/v1/conversations", params={"tenant_id": str(mine.tenant_id), "q": "0000002"}, headers=AUTH
    )
    assert [c["contact_external_id"] for c in by_phone.json()["results"]] == ["5511900000002"]
    unread = await client.get(
        "/internal/v1/conversations/unread-count", params={"tenant_id": str(mine.tenant_id)}, headers=AUTH
    )
    assert unread.json() == {"count": 2}


async def test_other_tenants_conversation_is_not_found(client, make_account):
    mine = await make_account()
    other = await make_account()
    await incoming(client, other)
    theirs = (
        await client.get("/internal/v1/conversations", params={"tenant_id": str(other.tenant_id)}, headers=AUTH)
    ).json()
    conversation_id = theirs["results"][0]["id"]

    url = f"/internal/v1/conversations/{conversation_id}"
    assert (await client.get(url, params={"tenant_id": str(mine.tenant_id)}, headers=AUTH)).status_code == 404
    body = {"tenant_id": str(mine.tenant_id), "text": "oi", "author_id": str(uuid.uuid4()), "author_name": "X"}
    assert (await client.post(f"{url}/messages", json=body, headers=AUTH)).status_code == 404
    assert (await client.post(f"{url}/read", json={"tenant_id": str(mine.tenant_id)}, headers=AUTH)).status_code == 404


async def test_reply_is_queued_marks_read_and_shows_in_history(client, session, account):
    await incoming(client, account, text="Vocês atendem amanhã de manhã?")
    tenant = {"tenant_id": str(account.tenant_id)}
    conversation_id = (await client.get("/internal/v1/conversations", params=tenant, headers=AUTH)).json()["results"][
        0
    ]["id"]
    url = f"/internal/v1/conversations/{conversation_id}"

    body = {**tenant, "text": "  Temos às 10h.  ", "author_id": str(uuid.uuid4()), "author_name": "Paula"}
    sent = (await client.post(f"{url}/messages", json=body, headers=AUTH)).json()
    assert sent["text"] == "Temos às 10h." and sent["status"] == "queued" and sent["author_name"] == "Paula"

    stored = await session.scalar(select(Message).where(Message.kind == MessageKind.STAFF_REPLY))
    assert stored is not None and stored.status == DeliveryStatus.QUEUED  # o worker entrega depois

    detail = (await client.get(url, params=tenant, headers=AUTH)).json()
    assert [m["direction"] for m in detail["messages"]] == ["inbound", "outbound"]
    assert detail["conversation"]["unread"] is False
    assert (await client.get("/internal/v1/conversations/unread-count", params=tenant, headers=AUTH)).json()[
        "count"
    ] == 0


async def test_read_close_and_reopen(client, account):
    await incoming(client, account)
    tenant = {"tenant_id": str(account.tenant_id)}
    conversation_id = (await client.get("/internal/v1/conversations", params=tenant, headers=AUTH)).json()["results"][
        0
    ]["id"]
    url = f"/internal/v1/conversations/{conversation_id}"

    assert (await client.post(f"{url}/read", json=tenant, headers=AUTH)).status_code == 204
    closed = (await client.post(f"{url}/status", json={**tenant, "status": "closed"}, headers=AUTH)).json()
    assert closed["status"] == "closed" and closed["unread"] is False
    open_list = await client.get("/internal/v1/conversations", params={**tenant, "status": "open"}, headers=AUTH)
    assert open_list.json()["count"] == 0

    # O cliente escreve de novo: a conversa reabre e volta a ter não lida.
    await incoming(client, account, text="Mais uma coisa")
    reopened = (await client.get(url, params=tenant, headers=AUTH)).json()["conversation"]
    assert reopened["status"] == "open" and reopened["unread"] is True
