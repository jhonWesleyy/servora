"""Operações sobre conversas usadas tanto na entrada (webhooks) quanto na saída (automações)."""

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.channels.models import ChannelAccount
from app.conversations.models import Conversation, ConversationStatus


async def upsert_conversation(
    session: AsyncSession, account: ChannelAccount, contact_external_id: str, contact_name: str | None
) -> Conversation:
    """A conversa do contato nesta conta, criada se ainda não existe (e reaberta se fechada).

    Upsert, para duas mensagens do mesmo contato chegando juntas não criarem duas conversas.
    """
    await session.execute(
        insert(Conversation)
        .values(
            tenant_id=account.tenant_id,
            channel_account_id=account.id,
            contact_external_id=contact_external_id,
            contact_name=contact_name,
        )
        .on_conflict_do_nothing(index_elements=["channel_account_id", "contact_external_id"])
    )
    conversation = await session.scalar(
        select(Conversation).where(
            Conversation.channel_account_id == account.id,
            Conversation.contact_external_id == contact_external_id,
        )
    )
    assert conversation is not None  # o upsert acima garante a linha
    if conversation.status == ConversationStatus.CLOSED:
        conversation.status = ConversationStatus.OPEN
    return conversation
