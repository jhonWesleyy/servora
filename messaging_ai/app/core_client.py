"""Client for the Django Core SaaS internal API (`/internal/v1/`).

This service never touches the Core's tables: customers, agenda, etc. are
read and changed only through these calls.
"""

import uuid
from dataclasses import dataclass
from typing import Annotated

import httpx
from fastapi import Depends, Request


class CoreError(Exception):
    """The Core could not be reached or refused the call. Callers must degrade gracefully."""


@dataclass(frozen=True)
class ResolvedCustomer:
    customer_id: uuid.UUID
    created: bool


class CoreClient:
    def __init__(self, http: httpx.AsyncClient):
        self._http = http

    async def resolve_customer(
        self, *, tenant_id: uuid.UUID, phone: str, name: str | None, channel: str
    ) -> ResolvedCustomer:
        """Find the tenant's customer by phone, creating a lead if there is none."""
        body = {"tenant_id": str(tenant_id), "phone": phone, "name": name or "", "channel": channel}
        try:
            response = await self._http.post("/internal/v1/customers/resolve/", json=body)
            response.raise_for_status()
            data = response.json()
            return ResolvedCustomer(customer_id=uuid.UUID(data["customer_id"]), created=data["created"])
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            raise CoreError(f"resolve_customer failed: {exc}") from exc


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
