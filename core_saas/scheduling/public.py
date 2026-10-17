"""Páginas públicas do cliente final (sem login): confirmar ou cancelar um horário.

Quem tem o link fala por aquele horário, e só por ele. As respostas mostram o
mínimo para a pessoa reconhecer o horário (nada de telefone, e-mail ou valores).
"""

from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from scheduling import confirmations

INVALID_LINK = {"detail": "Link inválido. Peça um novo ao estabelecimento."}


class PublicConfirmationView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "public_confirmation"

    def _describe(self, appointment):
        return {
            "business_name": appointment.tenant.name,
            "customer_first_name": appointment.customer.full_name.split(" ")[0],
            "service": appointment.service.name,
            "professional": appointment.professional.name,
            "starts_at": appointment.starts_at,
            "ends_at": appointment.ends_at,
            "timezone": appointment.tenant.timezone,
            "status": appointment.status,
            "can_respond": confirmations.can_respond(appointment),
        }

    def get(self, request, token):
        appointment = confirmations.appointment_from_token(token)
        if appointment is None:
            return Response(INVALID_LINK, status=status.HTTP_404_NOT_FOUND)
        return Response(self._describe(appointment))


class PublicRespondView(PublicConfirmationView):
    """`POST .../confirm/` ou `.../cancel/` (o tipo de resposta vem da URL)."""

    response_kind = ""

    def post(self, request, token):
        appointment = confirmations.appointment_from_token(token)
        if appointment is None:
            return Response(INVALID_LINK, status=status.HTTP_404_NOT_FOUND)
        # ValidationError (horário que não aceita mais resposta) vira 400 em common.exceptions.
        appointment = confirmations.respond(appointment, self.response_kind, via="link", request=request)
        return Response(self._describe(appointment))
