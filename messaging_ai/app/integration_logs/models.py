import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin


class EventStatus(StrEnum):
    RECEIVED = "received"
    PROCESSED = "processed"
    IGNORED = "ignored"  # evento autêntico sem nada a fazer (ex.: confirmação de entrega)
    FAILED = "failed"


class DeliveryAttempt(TimestampMixin, Base):
    """Cada tentativa de entregar uma mensagem de saída: o log técnico do envio."""

    __tablename__ = "delivery_attempts"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(index=True)
    message_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("messages.id"), index=True)
    attempt: Mapped[int]
    success: Mapped[bool]
    status_code: Mapped[int | None]
    error: Mapped[str | None] = mapped_column(Text)


class WebhookEvent(TimestampMixin, Base):
    """Todo evento recebido e autenticado: registro técnico e chave de idempotência.

    Requisições com chave desconhecida ou assinatura inválida são recusadas antes
    de qualquer coisa ser gravada.
    """

    __tablename__ = "webhook_events"
    __table_args__ = (UniqueConstraint("channel_account_id", "external_event_id"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(index=True)
    channel_account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("channel_accounts.id"))
    external_event_id: Mapped[str] = mapped_column(String(150))
    status: Mapped[str] = mapped_column(String(10), default=EventStatus.RECEIVED)
    error: Mapped[str | None] = mapped_column(Text)
    payload: Mapped[dict] = mapped_column(JSONB)
    processed_at: Mapped[datetime | None]
