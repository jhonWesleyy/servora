"""Cliente da API interna do Django Core SaaS (`/internal/v1/`).

Este serviço nunca toca nas tabelas do Core: clientes, agenda etc. só são lidos
e alterados por estas chamadas.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated

import httpx
from fastapi import Depends, Request


class CoreError(Exception):
    """O Core não respondeu ou recusou a chamada. Quem chama deve seguir funcionando sem ele."""


@dataclass(frozen=True)
class ResolvedCustomer:
    customer_id: uuid.UUID
    created: bool


class CoreClient:
    def __init__(self, http: httpx.AsyncClient):
        self._http = http
        self.confirmations = CoreConfirmations(http)

    async def resolve_customer(
        self, *, tenant_id: uuid.UUID, phone: str, name: str | None, channel: str
    ) -> ResolvedCustomer:
        """Encontra o cliente da empresa pelo telefone, criando um lead se não houver."""
        body = {"tenant_id": str(tenant_id), "phone": phone, "name": name or "", "channel": channel}
        try:
            response = await self._http.post("/internal/v1/customers/resolve/", json=body)
            response.raise_for_status()
            data = response.json()
            return ResolvedCustomer(customer_id=uuid.UUID(data["customer_id"]), created=data["created"])
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            raise CoreError(f"resolve_customer failed: {exc}") from exc


class ConfirmationClosed(Exception):
    """O horário não aceita mais resposta (já começou, foi cancelado ou concluído)."""


@dataclass(frozen=True)
class DueConfirmation:
    """Um horário que precisa do pedido de confirmação, como o Core o descreve."""

    tenant_id: uuid.UUID
    appointment_id: uuid.UUID
    customer_id: uuid.UUID
    customer_name: str
    phone: str
    consents: dict[str, bool]
    business_name: str
    timezone: str
    service: str
    professional: str
    starts_at: datetime
    confirmation_url: str


class CoreConfirmations:
    """Chamadas do Core usadas pela automação de confirmação."""

    def __init__(self, http: httpx.AsyncClient):
        self._http = http

    async def claim_due(self) -> list[DueConfirmation]:
        """Horários que precisam do pedido agora. O Core já os marca como pedidos."""
        try:
            response = await self._http.post("/internal/v1/confirmations/due/")
            response.raise_for_status()
            return [
                DueConfirmation(
                    tenant_id=uuid.UUID(item["tenant_id"]),
                    appointment_id=uuid.UUID(item["appointment_id"]),
                    customer_id=uuid.UUID(item["customer_id"]),
                    customer_name=item["customer_name"],
                    phone=item["phone"],
                    consents=item["consents"],
                    business_name=item["business_name"],
                    timezone=item["timezone"],
                    service=item["service"],
                    professional=item["professional"],
                    starts_at=datetime.fromisoformat(item["starts_at"]),
                    confirmation_url=item["confirmation_url"],
                )
                for item in response.json()["items"]
            ]
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            raise CoreError(f"claim_due failed: {exc}") from exc

    async def respond(self, *, tenant_id: uuid.UUID, appointment_id: str, response: str, channel: str) -> str:
        """Repassa a resposta do cliente (`confirm`/`cancel`); devolve a nova situação do horário."""
        body = {
            "tenant_id": str(tenant_id),
            "appointment_id": appointment_id,
            "response": response,
            "channel": channel,
        }
        try:
            answer = await self._http.post("/internal/v1/confirmations/respond/", json=body)
            if answer.status_code == 409:
                raise ConfirmationClosed(answer.json().get("detail", ""))
            answer.raise_for_status()
            return answer.json()["status"]
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            raise CoreError(f"respond failed: {exc}") from exc


def build_core_http(
    base_url: str, token: str, timeout: float, transport: httpx.AsyncBaseTransport | None = None
) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=transport,
        base_url=base_url,
        headers={"Authorization": f"Bearer {token}"},
        timeout=timeout,
    )


def get_core_client(request: Request) -> CoreClient:
    return CoreClient(request.app.state.core_http)


CoreDep = Annotated[CoreClient, Depends(get_core_client)]
