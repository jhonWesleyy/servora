"""Contrato dos adaptadores de canal.

Um adaptador confere a assinatura do provedor e transforma o payload em eventos
normalizados. Tudo depois disso (idempotência, conversas, automações, IA) não
depende do canal.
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
    # None para eventos sem nada a registrar (confirmações de entrega etc.).
    message: InboundMessage | None


class ChannelAdapter(Protocol):
    # Se `contact_external_id` é um telefone que o Core consegue casar com clientes.
    contact_is_phone: bool

    def verify_signature(self, body: bytes, headers: Headers, secret: str) -> bool: ...

    def parse(self, body: bytes) -> list[InboundEvent]:
        """Lança `InvalidPayload` se o corpo não for um payload válido para este canal."""
        ...


def valid_hmac_sha256(body: bytes, secret: str, signature: str | None) -> bool:
    """Confere uma assinatura `sha256=<hex>` (o mesmo formato usado pela Meta)."""
    if not signature:
        return False
    expected = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)
