"""Channel adapter contract.

An adapter verifies the provider's signature and turns its payload into
normalized events. Everything after that (idempotency, conversations,
automations, AI) is channel-agnostic.
"""

import hashlib
import hmac
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from starlette.datastructures import Headers


class InvalidPayload(Exception):
    pass


@dataclass(frozen=True)
class InboundMessage:
    external_id: str
    contact_external_id: str
    contact_name: str | None
    text: str | None
    sent_at: datetime
    content_type: str = "text"


@dataclass(frozen=True)
class InboundEvent:
    external_event_id: str
    payload: dict
    # None for events with nothing to ingest (delivery receipts, etc.).
    message: InboundMessage | None


class ChannelAdapter(Protocol):
    # Whether `contact_external_id` is a phone number the Core can match customers by.
    contact_is_phone: bool

    def verify_signature(self, body: bytes, headers: Headers, secret: str) -> bool: ...

    def parse(self, body: bytes) -> list[InboundEvent]:
        """Raise `InvalidPayload` if the body is not a valid payload for this channel."""
        ...


def valid_hmac_sha256(body: bytes, secret: str, signature: str | None) -> bool:
    """Check a `sha256=<hex>` signature (the format Meta also uses)."""
    if not signature:
        return False
    expected = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)
