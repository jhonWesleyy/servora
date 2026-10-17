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
