"""Importa todos os modelos para o `Base.metadata` ficar completo (Alembic, testes)."""

from app.channels.models import ChannelAccount
from app.conversations.models import Conversation, Message
from app.db import Base
from app.integration_logs.models import DeliveryAttempt, WebhookEvent

__all__ = ["Base", "ChannelAccount", "Conversation", "DeliveryAttempt", "Message", "WebhookEvent"]
