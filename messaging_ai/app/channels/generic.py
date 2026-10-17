"""Formato próprio de webhook, para o chat interno e o desenvolvimento local.

POST /webhooks/<webhook_key>
X-Signature: sha256=<hex HMAC-SHA256 of the raw body with the account secret>

{"event_id": "...", "message": {"id": "...", "from": "5511987654321",
 "from_name": "Ana", "text": "Oi", "timestamp": "2026-09-22T10:00:00-03:00"}}
"""

import json
import re

from pydantic import AwareDatetime, BaseModel, Field, ValidationError
from starlette.datastructures import Headers

from app.channels.base import InboundEvent, InboundMessage, InvalidPayload, valid_hmac_sha256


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
