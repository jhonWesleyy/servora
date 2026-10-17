"""API interna para os outros serviços do AtendePro (`/internal/v1/`).

Quem chama são serviços confiáveis, autenticados por um token compartilhado
(`INTERNAL_SERVICE_TOKEN`). Eles informam a empresa explicitamente porque já a
resolveram no servidor (ex.: o Messaging a descobre pela conta de canal por trás da
URL do webhook). Nunca exponha estas rotas publicamente.
"""

import hmac

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers, status
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from audit.services import record
from crm.models import Customer, CustomerSource, CustomerStatus, normalize_phone
from scheduling import confirmations
from scheduling.models import Appointment
from tenants.models import Tenant


class IsInternalService(BasePermission):
    def has_permission(self, request, view):
        expected = settings.INTERNAL_SERVICE_TOKEN
        scheme, _, token = request.headers.get("Authorization", "").partition(" ")
        return bool(expected) and scheme == "Bearer" and hmac.compare_digest(token, expected)


class InternalAPIView(APIView):
    authentication_classes = []
    permission_classes = [IsInternalService]


CHANNEL_SOURCES = {"whatsapp": CustomerSource.WHATSAPP, "instagram": CustomerSource.INSTAGRAM}


class ResolveCustomerSerializer(serializers.Serializer):
    tenant_id = serializers.UUIDField()
    phone = serializers.CharField(max_length=30)
    name = serializers.CharField(max_length=150, allow_blank=True, required=False, default="")
    channel = serializers.CharField(max_length=20)

    def validate_phone(self, value):
        try:
            phone = normalize_phone(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError("Telefone inválido.") from exc
        if not phone:
            raise serializers.ValidationError("Telefone inválido.")
        return phone


class ResolveCustomerView(InternalAPIView):
    """Encontra o cliente da empresa pelo telefone ou cria um lead (`lead.created_from_conversation`).

    `{"tenant_id", "phone", "name", "channel"}` → `{"customer_id", "created", "status"}`
    """

    def post(self, request):
        serializer = ResolveCustomerSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        tenant = Tenant.objects.filter(pk=data["tenant_id"], is_active=True).first()
        if tenant is None:
            return Response({"detail": "Tenant não encontrado."}, status=status.HTTP_404_NOT_FOUND)

        customer, created = Customer.objects.get_or_create(
            tenant=tenant,
            phone=data["phone"],
            defaults={
                "full_name": data["name"] or data["phone"],
                "status": CustomerStatus.LEAD,
                "source": CHANNEL_SOURCES.get(data["channel"], CustomerSource.OTHER),
            },
        )
        if created:
            record(
                "crm.lead_created_from_conversation",
                tenant=tenant,
                target=customer,
                changes={"channel": data["channel"]},
            )
        return Response(
            {"customer_id": str(customer.id), "created": created, "status": customer.status},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class DueConfirmationsView(InternalAPIView):
    """Reivindica os horários que precisam do pedido de confirmação (`appointment.confirmation.requested`).

    `POST` sem corpo → `{"items": [...]}`. Cada horário sai uma única vez: a chamada
    já o marca como pedido. O texto da mensagem é decidido pelo serviço de Mensagens;
    aqui vão só os dados e o consentimento por canal (LGPD).
    """

    def post(self, request):
        items = []
        for appointment in confirmations.claim_due_confirmations():
            customer = appointment.customer
            consents = {c.channel: c.granted for c in customer.consents.all()}
            items.append(
                {
                    "tenant_id": str(appointment.tenant_id),
                    "appointment_id": str(appointment.pk),
                    "customer_id": str(customer.pk),
                    "customer_name": customer.full_name,
                    "phone": customer.phone,
                    "consents": consents,
                    "business_name": appointment.tenant.name,
                    "timezone": appointment.tenant.timezone,
                    "service": appointment.service.name,
                    "professional": appointment.professional.name,
                    "starts_at": appointment.starts_at.isoformat(),
                    "confirmation_url": confirmations.confirmation_url(appointment),
                }
            )
        return Response({"items": items})


class RespondSerializer(serializers.Serializer):
    tenant_id = serializers.UUIDField()
    appointment_id = serializers.UUIDField()
    response = serializers.ChoiceField(choices=[confirmations.Response.CONFIRM, confirmations.Response.CANCEL])
    channel = serializers.CharField(max_length=20)


class RespondToConfirmationView(InternalAPIView):
    """Resposta do cliente à mensagem de confirmação (`appointment.confirmed` ou cancelamento).

    `{"tenant_id", "appointment_id", "response": "confirm"|"cancel", "channel"}` →
    `{"status"}`; 409 quando o horário não aceita mais resposta.
    """

    def post(self, request):
        serializer = RespondSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        # O tenant_id restringe a busca: um serviço não consegue mexer em horário de outra empresa por engano.
        appointment = Appointment.objects.filter(
            pk=data["appointment_id"], tenant_id=data["tenant_id"], tenant__is_active=True
        ).first()
        if appointment is None:
            return Response({"detail": "Horário não encontrado."}, status=status.HTTP_404_NOT_FOUND)
        try:
            appointment = confirmations.respond(appointment, data["response"], via=data["channel"])
        except DjangoValidationError as exc:
            return Response({"detail": exc.messages[0]}, status=status.HTTP_409_CONFLICT)
        return Response({"status": appointment.status})
