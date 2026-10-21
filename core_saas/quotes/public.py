"""Página pública do orçamento (sem login): o cliente vê e aprova ou recusa.

Quem tem o link fala por aquele orçamento, e só por ele. A resposta mostra o que o
cliente precisa para decidir (itens, valores, validade) e nada de telefone, e-mail
ou dados internos.
"""

from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from quotes import approvals
from quotes.models import QuoteStatus

INVALID_LINK = {"detail": "Link inválido ou substituído por uma versão mais nova. Peça o link atual à empresa."}


class PublicQuoteView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "public_quote"

    def _describe(self, quote):
        # Valores como texto com duas casas, como no resto da API: nunca passam por ponto flutuante.
        # Para o cliente, aprovar e "virar OS" são a mesma coisa.
        shown_status = QuoteStatus.APPROVED if quote.status == QuoteStatus.CONVERTED else quote.status
        return {
            "business_name": quote.tenant.name,
            "customer_first_name": quote.customer.full_name.split(" ")[0],
            "number": quote.number,
            "items": [
                {
                    "description": item.description,
                    "quantity": str(item.quantity),
                    "unit_price": str(item.unit_price),
                    "total": str(item.total),
                }
                for item in quote.items.all()
            ],
            "subtotal": str(quote.subtotal),
            "discount": str(quote.discount),
            "total": str(quote.total),
            "valid_until": quote.valid_until,
            "notes": quote.notes,
            "status": shown_status,
            "is_expired": quote.is_expired,
            "decided_at": quote.decided_at,
            "can_respond": approvals.can_decide(quote),
        }

    def get(self, request, token):
        quote = approvals.quote_from_token(token)
        if quote is None:
            return Response(INVALID_LINK, status=status.HTTP_404_NOT_FOUND)
        return Response(self._describe(quote))


class PublicQuoteDecisionView(PublicQuoteView):
    """`POST .../approve/` ou `.../reject/` (`{"reason"}` opcional na recusa)."""

    decision = ""

    def post(self, request, token):
        quote = approvals.quote_from_token(token)
        if quote is None:
            return Response(INVALID_LINK, status=status.HTTP_404_NOT_FOUND)
        # ValidationError (já respondido, vencido) vira 400 em common.exceptions.
        approvals.decide(quote, self.decision, reason=str(request.data.get("reason", "")), request=request)
        return Response(self._describe(approvals.quote_from_token(token)))
