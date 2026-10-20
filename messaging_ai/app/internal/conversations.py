"""Conversas para o painel (chat interno), servidas ao Core pela API interna.

O painel nunca fala direto com este serviço: o Core autentica a pessoa, confere a
empresa e a permissão e repassa a chamada para cá com o `tenant_id` (ADR 0006).
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.channels.models import ChannelAccount
from app.conversations.models import Conversation, ConversationStatus, Direction, Message, MessageKind
from app.db import SessionDep
from app.delivery.service import queue_message
from app.internal.auth import ServiceAuth

router = APIRouter(prefix="/internal/v1", tags=["internal"], dependencies=[ServiceAuth])

PAGE_SIZE = 30
HISTORY_SIZE = 50


class ConversationOut(BaseModel):
    id: uuid.UUID
    channel: str
    channel_account_name: str
    contact_external_id: str
    contact_name: str | None
    customer_id: uuid.UUID | None
    status: str
    last_message_at: datetime | None
    last_message_text: str | None = None
    last_message_direction: str | None = None
    unread: bool = False


class MessageOut(BaseModel):
    id: uuid.UUID
    direction: str
    text: str | None
    kind: str | None
    status: str
    author_name: str | None
    created_at: datetime
    sent_at: datetime | None

    @classmethod
    def of(cls, message: Message) -> MessageOut:
        return cls(
            id=message.id,
            direction=message.direction,
            text=message.text,
            kind=message.kind,
            status=message.status,
            author_name=(message.meta or {}).get("author_name"),
            created_at=message.created_at,
            sent_at=message.sent_at,
        )


class ConversationPage(BaseModel):
    count: int
    results: list[ConversationOut]


class ConversationDetail(BaseModel):
    conversation: ConversationOut
    messages: list[MessageOut]
    has_older: bool


def _unread():
    """Existe mensagem recebida depois da última leitura da equipe."""
    return exists().where(
        Message.conversation_id == Conversation.id,
        Message.direction == Direction.INBOUND,
        or_(Conversation.staff_read_at.is_(None), Message.created_at > Conversation.staff_read_at),
    )


def _base(tenant_id: uuid.UUID):
    return (
        select(Conversation, ChannelAccount.channel, ChannelAccount.name, _unread().label("unread"))
        .join(ChannelAccount, Conversation.channel_account_id == ChannelAccount.id)
        .where(Conversation.tenant_id == tenant_id)
    )


def _out(conversation: Conversation, channel: str, account_name: str, unread: bool, last: Message | None = None):
    return ConversationOut(
        id=conversation.id,
        channel=channel,
        channel_account_name=account_name,
        contact_external_id=conversation.contact_external_id,
        contact_name=conversation.contact_name,
        customer_id=conversation.customer_id,
        status=conversation.status,
        last_message_at=conversation.last_message_at,
        last_message_text=last.text if last else None,
        last_message_direction=last.direction if last else None,
        unread=unread,
    )


async def _get(session: AsyncSession, tenant_id: uuid.UUID, conversation_id: uuid.UUID):
    row = (await session.execute(_base(tenant_id).where(Conversation.id == conversation_id))).first()
    if row is None:
        # 404 também para conversa de outra empresa: não revela que ela existe.
        raise HTTPException(status_code=404, detail="Conversa não encontrada.")
    return row


@router.get("/conversations", response_model=ConversationPage)
async def list_conversations(
    session: SessionDep,
    tenant_id: uuid.UUID,
    status: Literal["open", "closed", ""] = "",
    q: Annotated[str, Query(max_length=100)] = "",
    page: Annotated[int, Query(ge=1)] = 1,
):
    """Conversas da empresa, das mais recentes para as mais antigas.

    `status=open` inclui as em atendimento humano (`handoff`); `q` busca por nome ou telefone.
    """
    query = _base(tenant_id)
    if status == "open":
        query = query.where(Conversation.status != ConversationStatus.CLOSED)
    elif status == "closed":
        query = query.where(Conversation.status == ConversationStatus.CLOSED)
    if q := q.strip():
        digits = "".join(ch for ch in q if ch.isdigit())
        match = Conversation.contact_name.ilike(f"%{q}%")
        if len(digits) >= 4:
            match = or_(match, Conversation.contact_external_id.contains(digits))
        query = query.where(match)

    count = await session.scalar(select(func.count()).select_from(query.subquery()))
    rows = (
        await session.execute(
            query.order_by(
                func.coalesce(Conversation.last_message_at, Conversation.created_at).desc(),
                Conversation.created_at.desc(),  # desempate estável entre páginas
            )
            .offset((page - 1) * PAGE_SIZE)
            .limit(PAGE_SIZE)
        )
    ).all()
    # Última mensagem de cada conversa da página, numa consulta só (prévia na lista).
    ids = [row[0].id for row in rows]
    latest: dict[uuid.UUID, Message] = {}
    if ids:
        ranked = (
            select(
                Message,
                func.row_number()
                .over(partition_by=Message.conversation_id, order_by=Message.created_at.desc())
                .label("n"),
            )
            .where(Message.conversation_id.in_(ids))
            .subquery()
        )
        for message in await session.scalars(
            select(Message).join(ranked, and_(Message.id == ranked.c.id, ranked.c.n == 1))
        ):
            latest[message.conversation_id] = message
    return ConversationPage(
        count=count or 0,
        results=[_out(c, channel, name, unread, latest.get(c.id)) for c, channel, name, unread in rows],
    )


@router.get("/conversations/unread-count")
async def unread_count(session: SessionDep, tenant_id: uuid.UUID) -> dict:
    """Quantas conversas abertas têm mensagem não lida (o número ao lado de "Conversas" no menu)."""
    count = await session.scalar(
        select(func.count())
        .select_from(Conversation)
        .where(Conversation.tenant_id == tenant_id, Conversation.status != ConversationStatus.CLOSED, _unread())
    )
    return {"count": count or 0}


@router.get("/conversations/{conversation_id}", response_model=ConversationDetail)
async def conversation_detail(
    session: SessionDep, tenant_id: uuid.UUID, conversation_id: uuid.UUID, before: datetime | None = None
):
    """A conversa com as últimas mensagens (em ordem cronológica); `before` pagina para trás."""
    conversation, channel, name, unread = await _get(session, tenant_id, conversation_id)
    query = select(Message).where(Message.conversation_id == conversation.id)
    if before is not None:
        query = query.where(Message.created_at < before)
    newest_first = list(await session.scalars(query.order_by(Message.created_at.desc()).limit(HISTORY_SIZE + 1)))
    return ConversationDetail(
        conversation=_out(conversation, channel, name, unread),
        messages=[MessageOut.of(m) for m in reversed(newest_first[:HISTORY_SIZE])],
        has_older=len(newest_first) > HISTORY_SIZE,
    )


class ReplyIn(BaseModel):
    tenant_id: uuid.UUID
    text: str = Field(min_length=1, max_length=4000)
    author_id: uuid.UUID
    author_name: str = Field(max_length=150)


@router.post("/conversations/{conversation_id}/messages", response_model=MessageOut, status_code=201)
async def reply(session: SessionDep, conversation_id: uuid.UUID, body: ReplyIn):
    """Resposta da equipe: vai para a fila de saída, e o worker entrega com retentativas."""
    conversation, *_ = await _get(session, body.tenant_id, conversation_id)
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Escreva a mensagem.")
    message = queue_message(
        conversation=conversation,
        text=text,
        kind=MessageKind.STAFF_REPLY,
        meta={"author_id": str(body.author_id), "author_name": body.author_name},
    )
    session.add(message)
    # Responder é ler: a conversa sai da lista de não lidas.
    conversation.staff_read_at = datetime.now(UTC)
    if conversation.status == ConversationStatus.CLOSED:
        conversation.status = ConversationStatus.OPEN
    await session.commit()
    await session.refresh(message)
    return MessageOut.of(message)


class TenantIn(BaseModel):
    tenant_id: uuid.UUID


@router.post("/conversations/{conversation_id}/read", status_code=204)
async def mark_read(session: SessionDep, conversation_id: uuid.UUID, body: TenantIn):
    conversation, *_ = await _get(session, body.tenant_id, conversation_id)
    conversation.staff_read_at = datetime.now(UTC)
    await session.commit()


class StatusIn(TenantIn):
    status: Literal["open", "closed"]


@router.post("/conversations/{conversation_id}/status", response_model=ConversationOut)
async def set_status(session: SessionDep, conversation_id: uuid.UUID, body: StatusIn):
    """Encerra ou reabre. Uma mensagem nova do cliente reabre a conversa sozinha."""
    conversation, channel, name, unread = await _get(session, body.tenant_id, conversation_id)
    conversation.status = body.status
    await session.commit()
    return _out(conversation, channel, name, unread)
