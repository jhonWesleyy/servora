import uuid
from enum import StrEnum

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from app.crypto import EncryptedString
from app.db import Base, TimestampMixin


class Channel(StrEnum):
    # Formato JSON próprio: chat interno e desenvolvimento local.
    GENERIC = "generic"
    WHATSAPP = "whatsapp"
    INSTAGRAM = "instagram"


class ChannelAccount(TimestampMixin, Base):
    """A conexão de uma empresa com um canal (ex.: um número de WhatsApp).

    É assim que os webhooks descobrem a empresa: a URL traz `webhook_key` e a conta
    traz `tenant_id`. O payload nunca decide a empresa.
    """

    __tablename__ = "channel_accounts"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(index=True)
    channel: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(100))
    # Identificador no provedor (id do número, id da conta do Instagram...).
    external_account_id: Mapped[str | None] = mapped_column(String(100))
    webhook_key: Mapped[str] = mapped_column(String(64), unique=True)
    webhook_secret: Mapped[str] = mapped_column(EncryptedString(255))
    # Canal genérico: para onde as mensagens de saída são entregues (POST assinado com o mesmo
    # segredo). Sem endereço, a conta só recebe; as mensagens de saída ficam como não entregáveis.
    outbound_url: Mapped[str | None] = mapped_column(String(500))
    is_active: Mapped[bool] = mapped_column(default=True)
