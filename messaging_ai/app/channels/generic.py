"""Formato próprio de webhook, para o chat interno e o desenvolvimento local.

POST /webhooks/<webhook_key>
X-Signature: sha256=<hex HMAC-SHA256 of the raw body with the account secret>

{"event_id": "...", "message": {"id": "...", "from": "5511987654321",
 "from_name": "Ana", "text": "Oi", "timestamp": "2026-09-22T10:00:00-03:00"}}

Saída: POST em `ChannelAccount.outbound_url`, assinado do mesmo jeito (`X-Signature`)
com o segredo da conta, para quem recebe conferir que veio do AtendePro:

{"message_id": "...", "to": "5511987654321", "text": "..."}
"""

import json
import re

import httpx
from pydantic import AwareDatetime, BaseModel, Field, ValidationError
from starlette.datastructures import Headers

from app.channels.base import (
    DeliveryError,
    InboundEvent,
    InboundMessage,
    InvalidPayload,
    NotDeliverable,
    OutboundMessage,
    sign_hmac_sha256,
    valid_hmac_sha256,
)
from app.channels.models import ChannelAccount


class _Message(BaseModel):
    id: str = Field(min_length=1, max_length=150)
    from_: str = Field(alias="from", min_length=1, max_length=100)
    from_name: str | None = Field(default=None, max_length=150)
    text: str
    timestamp: AwareDatetime


class _Payload(BaseModel):
    event_id: str = Field(min_length=1, max_length=150)
    message: _Message | None = None


class GenericAdapter:
    contact_is_phone = True

    def verify_signature(self, body: bytes, headers: Headers, secret: str) -> bool:
        return valid_hmac_sha256(body, secret, headers.get("x-signature"))

    def parse(self, body: bytes) -> list[InboundEvent]:
        try:
            raw = json.loads(body)
            payload = _Payload.model_validate(raw)
        except (ValueError, ValidationError) as exc:
            raise InvalidPayload(str(exc)) from exc

        message = None
        if payload.message is not None:
            m = payload.message
            message = InboundMessage(
                external_id=m.id,
                contact_external_id=re.sub(r"\D", "", m.from_) or m.from_,
                contact_name=m.from_name,
                text=m.text,
                sent_at=m.timestamp,
            )
        return [InboundEvent(external_event_id=payload.event_id, payload=raw, message=message)]

    async def send(self, http: httpx.AsyncClient, account: ChannelAccount, message: OutboundMessage) -> None:
        if not account.outbound_url:
            raise NotDeliverable("Conta sem endereço de saída (outbound_url).")
        body = json.dumps({"message_id": message.message_id, "to": message.to, "text": message.text}).encode()
        headers = {"Content-Type": "application/json", "X-Signature": sign_hmac_sha256(body, account.webhook_secret)}
        try:
            response = await http.post(account.outbound_url, content=body, headers=headers)
        except httpx.HTTPError as exc:
            raise DeliveryError(f"Falha de rede: {exc!r}") from exc
        if response.status_code == 429 or response.status_code >= 500:
            raise DeliveryError(f"Destino respondeu {response.status_code}.", response.status_code)
        if response.status_code >= 400:
            raise NotDeliverable(f"Destino recusou ({response.status_code}).", response.status_code)
