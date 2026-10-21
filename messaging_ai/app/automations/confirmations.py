"""Automação de confirmação das visitas técnicas.

1. O worker chama `request_confirmations` periodicamente. O Core devolve as visitas
   que precisam do pedido (já marcadas como pedidas, para nunca sair em dobro) e cada
   uma vira uma mensagem na fila de saída da conversa do cliente.
2. Quando o cliente responde, `handle_reply` lê "SIM" ou "NÃO" e repassa ao Core, que é
   quem confirma ou cancela de verdade (a automação nunca muda a agenda sozinha).
3. A resposta de volta ("confirmada", "cancelada") também vai pela fila de saída.

O texto da mensagem é decidido aqui; os dados da visita vêm do Core.
"""

import logging
import re
import unicodedata
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import case, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.channels.models import Channel, ChannelAccount
from app.conversations.models import Conversation, Direction, Message, MessageKind
from app.conversations.service import upsert_conversation
from app.core_client import ConfirmationClosed, CoreClient, CoreError, DueConfirmation
from app.delivery.service import queue_message

logger = logging.getLogger(__name__)

# Uma resposta só vale para o pedido feito nas últimas 48 h.
REPLY_WINDOW = timedelta(hours=48)

WEEKDAYS = ("segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo")

# Primeira palavra da resposta, sem acento e em minúsculas.
CONFIRM_WORDS = {"sim", "s", "1", "confirmo", "confirmado", "confirmar", "ok", "beleza", "certo", "claro"}
CANCEL_WORDS = {"nao", "n", "2", "cancelar", "cancela", "cancelo", "desmarcar"}

# Canais em que exigimos consentimento registrado no Core (LGPD). O genérico é o nosso
# chat interno / ambiente de desenvolvimento, sem contato com provedores externos.
CONSENT_CHANNELS = {Channel.WHATSAPP, Channel.INSTAGRAM}


@dataclass
class RequestResult:
    queued: int = 0
    skipped: dict[str, int] = field(default_factory=dict)

    def skip(self, reason: str) -> None:
        self.skipped[reason] = self.skipped.get(reason, 0) + 1


def describe_when(starts_at: datetime, timezone: str) -> str:
    """ "sexta-feira, 17/10, às 14:00", no fuso da empresa."""
    local = starts_at.astimezone(ZoneInfo(timezone))
    return f"{WEEKDAYS[local.weekday()]}, {local:%d/%m}, às {local:%H:%M}"


def request_text(item: DueConfirmation) -> str:
    first_name = item.customer_name.split(" ")[0] or "tudo bem"
    when = describe_when(item.starts_at, item.timezone)
    return (
        f"Olá, {first_name}! Lembrete da visita técnica de {item.business_name}: "
        f"{item.service} com o técnico {item.professional}, {when}.\n\n"
        "Responda SIM para confirmar ou NÃO se não puder receber o técnico nesse horário.\n"
        f"Se preferir, use o link: {item.confirmation_url}"
    )


def parse_reply(text: str | None) -> str | None:
    """ "confirm", "cancel" ou None quando a mensagem não é uma resposta ao pedido."""
    if not text:
        return None
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    words = re.findall(r"[a-z0-9]+", plain)
    if not words:
        return None
    if words[0] in CONFIRM_WORDS:
        return "confirm"
    if words[0] in CANCEL_WORDS:
        return "cancel"
    return None


async def _sending_account(session: AsyncSession, tenant_id) -> ChannelAccount | None:
    """A conta ativa da empresa por onde o pedido sai (WhatsApp antes do canal genérico)."""
    priority = case((ChannelAccount.channel == Channel.WHATSAPP, 0), else_=1)
    return await session.scalar(
        select(ChannelAccount)
        .where(
            ChannelAccount.tenant_id == tenant_id,
            ChannelAccount.is_active,
            ChannelAccount.channel.in_([Channel.WHATSAPP, Channel.GENERIC]),
        )
        .order_by(priority, ChannelAccount.created_at)
        .limit(1)
    )


async def request_confirmations(session: AsyncSession, core: CoreClient) -> RequestResult:
    """Coloca na fila de saída um pedido de confirmação para cada visita que o Core indicar."""
    result = RequestResult()
    try:
        items = await core.confirmations.claim_due()
    except CoreError:
        # Sem o Core não há o que pedir; a próxima rodada tenta de novo.
        logger.warning("Core unavailable; confirmation requests postponed")
        return result

    for item in items:
        account = await _sending_account(session, item.tenant_id)
        if account is None:
            # O escritório ainda pode confirmar pela tela "Confirmações" com o link.
            result.skip("no_channel")
            continue
        if not item.phone:
            result.skip("no_phone")
            continue
        if account.channel in CONSENT_CHANNELS and not item.consents.get(account.channel):
            result.skip("no_consent")
            continue
        conversation = await upsert_conversation(session, account, item.phone, item.customer_name)
        if conversation.customer_id is None:
            conversation.customer_id = item.customer_id
        session.add(
            queue_message(
                conversation=conversation,
                text=request_text(item),
                kind=MessageKind.CONFIRMATION_REQUEST,
                meta={"appointment_id": str(item.appointment_id), "answered": False},
            )
        )
        result.queued += 1
    await session.commit()
    if result.skipped:
        logger.info("Confirmation requests skipped: %s", result.skipped)
    return result


REPLIES = {
    "confirmed": "Prontinho, sua visita está confirmada. O técnico chega no horário combinado.",
    "cancelled": "Tudo bem, a visita foi cancelada. Se quiser remarcar, é só responder aqui.",
    "closed": "Essa visita não pode mais ser alterada por aqui. Fale com a gente para combinar.",
}


async def handle_reply(
    session: AsyncSession, core: CoreClient, account: ChannelAccount, conversation: Conversation, text: str | None
) -> bool:
    """Trata uma mensagem recebida como resposta a um pedido de confirmação, se for uma.

    Devolve True quando a mensagem foi usada como resposta.
    """
    answer = parse_reply(text)
    if answer is None:
        return False
    pending = await session.scalar(
        select(Message)
        .where(
            Message.conversation_id == conversation.id,
            Message.direction == Direction.OUTBOUND,
            Message.kind == MessageKind.CONFIRMATION_REQUEST,
            Message.meta["answered"].as_boolean().is_(False),
            Message.created_at >= datetime.now(UTC) - REPLY_WINDOW,
        )
        .order_by(Message.created_at.desc())
        .limit(1)
    )
    if pending is None:
        return False

    appointment_id = pending.meta["appointment_id"]
    try:
        status = await core.confirmations.respond(
            tenant_id=conversation.tenant_id, appointment_id=appointment_id, response=answer, channel=account.channel
        )
        reply = REPLIES.get(status, REPLIES["closed"])
    except ConfirmationClosed:
        reply = REPLIES["closed"]
    except CoreError:
        # Sem resposta do Core, o pedido continua em aberto: o cliente pode responder de novo.
        logger.warning("Core unavailable; reply to confirmation %s not processed", pending.id)
        return False

    # JSONB: atribuir um dicionário novo para o SQLAlchemy perceber a mudança.
    pending.meta = {**pending.meta, "answered": True, "response": answer}
    session.add(
        queue_message(
            conversation=conversation,
            text=reply,
            kind=MessageKind.CONFIRMATION_REPLY,
            meta={"appointment_id": appointment_id},
        )
    )
    return True
