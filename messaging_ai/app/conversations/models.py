import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin


class ConversationStatus(StrEnum):
    OPEN = "open"
    HANDOFF = "handoff"  # aguardando ou com atendimento humano
    CLOSED = "closed"


class Conversation(TimestampMixin, Base):
    """Uma conversa em andamento por contato em cada conta de canal."""

    __tablename__ = "conversations"
    __table_args__ = (UniqueConstraint("channel_account_id", "contact_external_id"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(index=True)
    channel_account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("channel_accounts.id"))
    # Dígitos do telefone no WhatsApp/genérico; id do usuário no Instagram.
    contact_external_id: Mapped[str] = mapped_column(String(100))
    contact_name: Mapped[str | None] = mapped_column(String(150))
    # Id do crm.Customer no Django. Nulo até o Core resolvê-lo.
    customer_id: Mapped[uuid.UUID | None]
    status: Mapped[str] = mapped_column(String(10), default=ConversationStatus.OPEN)
    last_message_at: Mapped[datetime | None]
    # Quando a equipe abriu a conversa no painel pela última vez; mensagens recebidas depois
    # disso contam como não lidas (uma marca por conversa, compartilhada pela equipe).
    staff_read_at: Mapped[datetime | None]


class Direction(StrEnum):
    INBOUND = "inbound"
    OUTBOUND = "outbound"


class DeliveryStatus(StrEnum):
    """Situação de uma mensagem. As de saída nascem `queued` e o worker as entrega (outbox)."""

    RECEIVED = "received"  # entrada: chegou pelo webhook
    QUEUED = "queued"  # saída: aguardando entrega (ou nova tentativa)
    SENT = "sent"
    FAILED = "failed"  # esgotou as tentativas
    UNDELIVERABLE = "undeliverable"  # o canal não tem como entregar (ex.: sem endereço de saída)


class MessageKind(StrEnum):
    """Para que serve uma mensagem de saída; as automações acham as suas por aqui."""

    CONFIRMATION_REQUEST = "confirmation_request"
    CONFIRMATION_REPLY = "confirmation_reply"
    # Escrita por alguém da equipe no painel (autor em `meta`).
    STAFF_REPLY = "staff_reply"


class Message(TimestampMixin, Base):
    """Mensagem recebida ou enviada. As de saída funcionam como fila (padrão outbox):
    gravadas na mesma transação que as criou e entregues depois pelo worker, com retentativas."""

    __tablename__ = "messages"
    __table_args__ = (UniqueConstraint("conversation_id", "direction", "external_id"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(index=True)
    conversation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("conversations.id"), index=True)
    direction: Mapped[str] = mapped_column(String(10))
    external_id: Mapped[str] = mapped_column(String(150))
    content_type: Mapped[str] = mapped_column(String(20), default="text")
    text: Mapped[str | None] = mapped_column(Text)
    # Entrada: horário informado pelo provedor. Saída: quando foi entregue (nulo até lá).
    sent_at: Mapped[datetime | None]
    status: Mapped[str] = mapped_column(String(15), default=DeliveryStatus.RECEIVED, server_default="received")
    kind: Mapped[str | None] = mapped_column(String(30))
    # Dados da automação que gerou a mensagem (ex.: `appointment_id`, `answered`).
    meta: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    attempts: Mapped[int] = mapped_column(default=0, server_default="0")
    next_attempt_at: Mapped[datetime | None] = mapped_column(index=True)
    last_error: Mapped[str | None] = mapped_column(Text)
