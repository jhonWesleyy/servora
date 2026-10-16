"""Ingestion of authenticated webhook events.

Runs inline in the request for now; in phase 2 the router will only store
the event and a Redis worker will call `ingest_events`.
"""

import logging
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.channels.base import ChannelAdapter, InboundEvent, InboundMessage
from app.channels.models import ChannelAccount
from app.conversations.models import Conversation, ConversationStatus, Direction, Message
from app.core_client import CoreClient, CoreError
from app.integration_logs.models import EventStatus, WebhookEvent

logger = logging.getLogger(__name__)


@dataclass
class IngestResult:
    received: int = 0
    duplicates: int = 0
    failed: int = 0


async def ingest_events(
    session: AsyncSession,
    core: CoreClient,
    account: ChannelAccount,
    adapter: ChannelAdapter,
    events: list[InboundEvent],
) -> IngestResult:
    result = IngestResult()
    for event in events:
        # Idempotency: providers retry, so the same event may arrive many times.
        event_id = await session.scalar(
            insert(WebhookEvent)
            .values(
                tenant_id=account.tenant_id,
                channel_account_id=account.id,
                external_event_id=event.external_event_id,
                payload=event.payload,
            )
            .on_conflict_do_nothing(index_elements=["channel_account_id", "external_event_id"])
            .returning(WebhookEvent.id)
        )
        if event_id is None:
            result.duplicates += 1
            continue
        result.received += 1

        status, error = EventStatus.IGNORED, None
        if event.message is not None:
            try:
                async with session.begin_nested():
                    await _ingest_message(session, core, account, adapter, event.message)
                status = EventStatus.PROCESSED
            except Exception as exc:
                logger.exception("Failed to ingest event %s", event.external_event_id)
                status, error = EventStatus.FAILED, repr(exc)
                result.failed += 1

        webhook_event = await session.get(WebhookEvent, event_id)
        assert webhook_event is not None  # inserted just above, same transaction
        webhook_event.status = status
        webhook_event.error = error
        webhook_event.processed_at = datetime.now(UTC)

    await session.commit()
    return result


async def _ingest_message(
    session: AsyncSession,
    core: CoreClient,
    account: ChannelAccount,
    adapter: ChannelAdapter,
    message: InboundMessage,
) -> None:
    # Upsert, so two first messages from the same contact arriving at once don't collide.
    await session.execute(
        insert(Conversation)
        .values(
            tenant_id=account.tenant_id,
            channel_account_id=account.id,
            contact_external_id=message.contact_external_id,
            contact_name=message.contact_name,
        )
        .on_conflict_do_nothing(index_elements=["channel_account_id", "contact_external_id"])
    )
    conversation = await session.scalar(
        select(Conversation).where(
            Conversation.channel_account_id == account.id,
            Conversation.contact_external_id == message.contact_external_id,
        )
    )
    assert conversation is not None  # the upsert above guarantees the row
    if conversation.status == ConversationStatus.CLOSED:
        conversation.status = ConversationStatus.OPEN

    if conversation.customer_id is None and adapter.contact_is_phone:
        try:
            resolved = await core.resolve_customer(
                tenant_id=account.tenant_id,
                phone=message.contact_external_id,
                name=message.contact_name,
                channel=account.channel,
            )
            conversation.customer_id = resolved.customer_id
        except CoreError:
            # The message must not be lost because the Core is down; the next
            # message from this contact retries the link.
            logger.warning("Core unavailable; conversation %s left without customer", conversation.id)

    if conversation.last_message_at is None or message.sent_at > conversation.last_message_at:
        conversation.last_message_at = message.sent_at
    await session.flush()

    await session.execute(
        insert(Message)
        .values(
            tenant_id=account.tenant_id,
            conversation_id=conversation.id,
            direction=Direction.INBOUND,
            external_id=message.external_id,
            content_type=message.content_type,
            text=message.text,
            sent_at=message.sent_at,
        )
        .on_conflict_do_nothing(index_elements=["conversation_id", "direction", "external_id"])
    )
    # Next steps (phase 2/3): automations, AI policy pipeline, human handoff.
