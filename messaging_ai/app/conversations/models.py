import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin


class ConversationStatus(StrEnum):
    OPEN = "open"
    HANDOFF = "handoff"  # waiting for / with a human
    CLOSED = "closed"


class Conversation(TimestampMixin, Base):
    """One ongoing thread per contact per channel account."""

    __tablename__ = "conversations"
    __table_args__ = (UniqueConstraint("channel_account_id", "contact_external_id"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(index=True)
    channel_account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("channel_accounts.id"))
    # Phone digits for WhatsApp/generic, provider user id for Instagram.
    contact_external_id: Mapped[str] = mapped_column(String(100))
    contact_name: Mapped[str | None] = mapped_column(String(150))
    # Django's crm.Customer id. Null until the Core resolves it.
    customer_id: Mapped[uuid.UUID | None]
    status: Mapped[str] = mapped_column(String(10), default=ConversationStatus.OPEN)
    last_message_at: Mapped[datetime | None]


class Direction(StrEnum):
    INBOUND = "inbound"
    OUTBOUND = "outbound"


class Message(TimestampMixin, Base):
    __tablename__ = "messages"
    __table_args__ = (UniqueConstraint("conversation_id", "direction", "external_id"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(index=True)
    conversation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("conversations.id"), index=True)
    direction: Mapped[str] = mapped_column(String(10))
    external_id: Mapped[str] = mapped_column(String(150))
    content_type: Mapped[str] = mapped_column(String(20), default="text")
    text: Mapped[str | None] = mapped_column(Text)
    sent_at: Mapped[datetime]
