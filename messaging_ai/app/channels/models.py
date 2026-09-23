import uuid
from enum import StrEnum

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from app.crypto import EncryptedString
from app.db import Base, TimestampMixin


class Channel(StrEnum):
    # Our own JSON format: internal chat and local development.
    GENERIC = "generic"
    WHATSAPP = "whatsapp"
    INSTAGRAM = "instagram"


class ChannelAccount(TimestampMixin, Base):
    """A tenant's connection to a channel (e.g. one WhatsApp number).

    This is how webhooks resolve the tenant: the URL carries `webhook_key`,
    the account carries `tenant_id`. The payload never decides the tenant.
    """

    __tablename__ = "channel_accounts"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(index=True)
    channel: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(100))
    # Provider-side identifier (phone number id, IG account id...).
    external_account_id: Mapped[str | None] = mapped_column(String(100))
    webhook_key: Mapped[str] = mapped_column(String(64), unique=True)
    webhook_secret: Mapped[str] = mapped_column(EncryptedString(255))
    is_active: Mapped[bool] = mapped_column(default=True)
