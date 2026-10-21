"""Aprovação do orçamento pelo cliente, pelo link recebido no WhatsApp (ADR 0008).

O token é assinado (`django.core.signing`), sem tabela, e carrega o id do orçamento e o
instante em que ele foi enviado: editar e reenviar gera outro link, e o anterior para de
valer. Aprovar abre a ordem de serviço na hora, sem esperar alguém da empresa.
Todas as respostas do cliente passam por aqui.
"""

from django.conf import settings
from django.core import signing
from django.core.exceptions import ValidationError

from audit.services import record
from quotes.models import Quote, QuoteStatus
from quotes.services import promote_lead
from work_orders.services import create_from_quote

SALT = "quotes.customer-approval"


class Decision:
    APPROVE = "approve"
    REJECT = "reject"


def approval_token(quote: Quote) -> str:
    assert quote.sent_at is not None, "Só orçamentos enviados têm link de aprovação."
    return signing.dumps({"q": str(quote.pk), "s": quote.sent_at.isoformat()}, salt=SALT, compress=True)


def approval_url(quote: Quote) -> str:
    return f"{settings.PUBLIC_APP_URL}/orcamento/{approval_token(quote)}"


def quote_from_token(token: str) -> Quote | None:
    """O orçamento do link, ou None se o link for inválido, de um envio anterior ou de empresa inativa."""
    try:
        data = signing.loads(token, salt=SALT)
    except signing.BadSignature:
        return None
    quote = (
        Quote.objects.select_related("tenant", "customer")
        .prefetch_related("items")
        .filter(pk=data.get("q"), tenant__is_active=True)
        .first()
    )
    if quote is None or quote.sent_at is None or quote.sent_at.isoformat() != data.get("s"):
        return None
    return quote


def can_decide(quote: Quote) -> bool:
    """O cliente responde enquanto o orçamento está enviado e dentro da validade."""
    return quote.status == QuoteStatus.SENT and not quote.is_expired


def decide(quote: Quote, decision: str, *, reason: str = "", request=None) -> Quote:
    """Aprova (e abre a OS) ou recusa a pedido do cliente. Lança `ValidationError` se o
    orçamento não aceita mais resposta."""
    quote = Quote.objects.select_for_update().select_related("tenant", "customer").get(pk=quote.pk)
    if quote.status != QuoteStatus.SENT:
        raise ValidationError("Este orçamento já foi respondido ou está sendo revisado pela empresa.")
    if quote.is_expired:
        raise ValidationError("A validade deste orçamento passou. Peça uma versão atualizada à empresa.")

    who = {"by": "customer", "via": "link"}
    if decision == Decision.APPROVE:
        promoted = promote_lead(quote)
        quote.transition_to(QuoteStatus.APPROVED)
        quote.save()
        extra = {"customer_promoted_from_lead": True} if promoted else {}
        record(
            "quotes.quote_approved",
            tenant=quote.tenant,
            target=quote,
            changes={"from": QuoteStatus.SENT, "to": QuoteStatus.APPROVED, **who, **extra},
            request=request,
        )
        # O cliente aprovou: a OS nasce agora, pronta para a empresa agendar a visita.
        quote.transition_to(QuoteStatus.CONVERTED)
        quote.save()
        work_order = create_from_quote(quote)
        record(
            "quotes.quote_converted",
            tenant=quote.tenant,
            target=quote,
            changes={"from": QuoteStatus.APPROVED, "to": QuoteStatus.CONVERTED, "work_order": work_order.number, **who},
            request=request,
        )
    elif decision == Decision.REJECT:
        reason = reason.strip()[:200]
        quote.transition_to(QuoteStatus.REJECTED, reason=reason)
        quote.save()
        record(
            "quotes.quote_rejected",
            tenant=quote.tenant,
            target=quote,
            changes={"from": QuoteStatus.SENT, "to": QuoteStatus.REJECTED, "reason": reason, **who},
            request=request,
        )
    else:
        raise ValidationError({"decision": "Use approve ou reject."})
    return quote
