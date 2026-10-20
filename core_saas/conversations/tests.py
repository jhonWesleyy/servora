"""Chat interno no Core: repasse ao serviço de Mensagens com a empresa certa, nomes de
clientes só da própria empresa, auditoria sem conteúdo e falhas traduzidas."""

import json
import uuid

import httpx
import pytest

from audit.models import AuditLog
from crm.models import Customer
from integrations.messaging import MessagingClient
from permissions.roles import Role

pytestmark = pytest.mark.django_db

URL = "/api/v1/conversations/"


class FakeMessaging:
    """Serviço de Mensagens falso: anota as chamadas e devolve respostas prontas."""

    def __init__(self):
        self.requests: list[httpx.Request] = []
        self.response = httpx.Response(200, json={"count": 0, "results": []})

    def handler(self, request):
        self.requests.append(request)
        return self.response


@pytest.fixture
def messaging(monkeypatch):
    fake = FakeMessaging()
    client = MessagingClient(httpx.Client(transport=httpx.MockTransport(fake.handler), base_url="http://messaging"))
    monkeypatch.setattr("conversations.api.get_messaging_client", lambda: client)
    return fake


@pytest.fixture
def member(tenant, make_member):
    return make_member(tenant, role=Role.STAFF)


@pytest.fixture
def client(member, tenant, api_for):
    return api_for(member.user, tenant)


def conversation(customer_id=None):
    return {
        "id": str(uuid.uuid4()),
        "channel": "generic",
        "channel_account_name": "Chat",
        "contact_external_id": "5511987654321",
        "contact_name": "Ana",
        "customer_id": str(customer_id) if customer_id else None,
        "status": "open",
        "last_message_at": None,
        "unread": True,
    }


def test_list_uses_the_request_tenant_and_only_its_customers(client, messaging, tenant, other_tenant):
    mine = Customer.objects.create(tenant=tenant, full_name="Ana Souza")
    foreign = Customer.objects.create(tenant=other_tenant, full_name="Cliente de outra empresa")
    messaging.response = httpx.Response(
        200, json={"count": 2, "results": [conversation(mine.pk), conversation(foreign.pk)]}
    )

    body = client.get(URL, {"status": "open", "q": "ana", "tenant_id": str(other_tenant.id)}).json()

    sent = messaging.requests[0]
    assert sent.url.params["tenant_id"] == str(tenant.id)  # nunca o que veio da query string
    assert sent.url.params["status"] == "open" and sent.url.params["q"] == "ana"
    assert body["results"][0]["customer"] == {"id": str(mine.pk), "name": "Ana Souza"}
    assert body["results"][1]["customer"] is None


def test_reply_sends_the_author_and_audits_without_the_text(client, messaging, member, tenant):
    conversation_id = uuid.uuid4()
    messaging.response = httpx.Response(201, json={"id": str(uuid.uuid4()), "text": "Temos às 10h."})

    response = client.post(f"{URL}{conversation_id}/messages/", {"text": "  Temos às 10h. "}, format="json")

    assert response.status_code == 201
    payload = json.loads(messaging.requests[0].content)
    assert payload == {
        "tenant_id": str(tenant.id),
        "text": "Temos às 10h.",
        "author_id": str(member.user.pk),
        "author_name": member.user.email,
    }
    log = AuditLog.objects.get(action="conversations.reply_sent")
    assert log.changes == {"conversation_id": str(conversation_id)} and log.tenant == tenant
    assert client.post(f"{URL}{conversation_id}/messages/", {"text": "   "}, format="json").status_code == 400


def test_failures_become_clear_answers(client, messaging):
    conversation_id = uuid.uuid4()
    messaging.response = httpx.Response(404, json={"detail": "x"})
    assert client.get(f"{URL}{conversation_id}/").status_code == 404
    messaging.response = httpx.Response(500)
    response = client.get(URL)
    assert response.status_code == 503 and "não respondeu" in response.json()["detail"]
    assert client.post(f"{URL}{conversation_id}/status/", {"status": "archived"}, format="json").status_code == 400


def test_needs_a_tenant_member(messaging, tenant, other_tenant, make_member, api_for):
    outsider = make_member(other_tenant, role=Role.OWNER)
    assert api_for(outsider.user, tenant).get(URL).status_code == 403
    assert messaging.requests == []
