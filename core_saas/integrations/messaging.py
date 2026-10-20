"""Cliente da API interna do serviço de Mensagens (`/internal/v1/` dele).

O Core não lê as tabelas de conversas: pede ao serviço dono delas, sempre com o
`tenant_id` da requisição já validada aqui (ADR 0002 e 0006).
"""

from functools import cache

import httpx
from django.conf import settings


class MessagingUnavailable(Exception):
    """O serviço de Mensagens não respondeu ou falhou (rede, 5xx)."""


class MessagingNotFound(Exception):
    """O recurso não existe para esta empresa (inclui conversas de outra empresa)."""


class MessagingClient:
    def __init__(self, http: httpx.Client):
        self._http = http

    def _call(self, method: str, path: str, **kwargs):
        try:
            response = self._http.request(method, f"/internal/v1{path}", **kwargs)
        except httpx.HTTPError as exc:
            raise MessagingUnavailable(repr(exc)) from exc
        if response.status_code == 404:
            raise MessagingNotFound()
        if response.status_code >= 400:
            raise MessagingUnavailable(f"{response.status_code}: {response.text[:200]}")
        return response.json() if response.content else None

    def list_conversations(self, tenant_id, *, status="", q="", page=1):
        params = {"tenant_id": str(tenant_id), "status": status, "q": q, "page": page}
        return self._call("GET", "/conversations", params=params)

    def unread_count(self, tenant_id):
        data = self._call("GET", "/conversations/unread-count", params={"tenant_id": str(tenant_id)})
        return (data or {}).get("count", 0)

    def conversation(self, tenant_id, conversation_id, *, before=None):
        params = {"tenant_id": str(tenant_id), **({"before": before} if before else {})}
        return self._call("GET", f"/conversations/{conversation_id}", params=params)

    def reply(self, tenant_id, conversation_id, *, text, author_id, author_name):
        body = {"tenant_id": str(tenant_id), "text": text, "author_id": str(author_id), "author_name": author_name}
        return self._call("POST", f"/conversations/{conversation_id}/messages", json=body)

    def mark_read(self, tenant_id, conversation_id):
        return self._call("POST", f"/conversations/{conversation_id}/read", json={"tenant_id": str(tenant_id)})

    def set_status(self, tenant_id, conversation_id, status):
        body = {"tenant_id": str(tenant_id), "status": status}
        return self._call("POST", f"/conversations/{conversation_id}/status", json=body)


@cache
def get_messaging_client() -> MessagingClient:
    """Um cliente por processo (reaproveita conexões). Os testes trocam o transporte por um falso."""
    return MessagingClient(
        httpx.Client(
            base_url=settings.MESSAGING_API_URL,
            headers={"Authorization": f"Bearer {settings.INTERNAL_SERVICE_TOKEN}"},
            timeout=settings.MESSAGING_TIMEOUT_SECONDS,
        )
    )
