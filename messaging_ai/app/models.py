"""Imports every model so `Base.metadata` is complete (Alembic, tests)."""

from app.channels.models import ChannelAccount
from app.conversations.models import Conversation, Message
from app.db import Base
from app.integration_logs.models import WebhookEvent

__all__ = ["Base", "ChannelAccount", "Conversation", "Message", "WebhookEvent"]
