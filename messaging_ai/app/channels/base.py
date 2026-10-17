"""Contrato dos adaptadores de canal.

Um adaptador confere a assinatura do provedor e transforma o payload em eventos
normalizados. Tudo depois disso (idempotência, conversas, automações, IA) não
depende do canal.
"""

import hashlib
import hmac
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Protocol

import httpx
from starlette.datastructures import Headers

if TYPE_CHECKING:
    from app.channels.models import ChannelAccount


class InvalidPayload(Exception):
    pass


class DeliveryError(Exception):
    """Falha temporária ao entregar (rede, 5xx, 429): vale tentar de novo mais tarde."""

    def __init__(self, message: str, status_code: int | None = None):
        super().__init__(message)
        self.status_code = status_code


class NotDeliverable(DeliveryError):
    """Falha definitiva (conta sem saída, destino recusado): tentar de novo não adianta."""


@dataclass(frozen=True)
class OutboundMessage:
    """O que um adaptador precisa para entregar uma mensagem."""

    message_id: str
    to: str
    text: str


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

    async def send(self, http: httpx.AsyncClient, account: ChannelAccount, message: OutboundMessage) -> None:
        """Entrega a mensagem. Lança `DeliveryError` (temporária) ou `NotDeliverable` (definitiva)."""
        ...


def sign_hmac_sha256(body: bytes, secret: str) -> str:
    return "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def valid_hmac_sha256(body: bytes, secret: str, signature: str | None) -> bool:
    """Confere uma assinatura `sha256=<hex>` (o mesmo formato usado pela Meta)."""
    if not signature:
        return False
    return hmac.compare_digest(sign_hmac_sha256(body, secret), signature)
