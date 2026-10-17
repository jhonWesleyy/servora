import uuid
from datetime import datetime, timedelta

from django.db.models import Q, QuerySet
from rest_framework.exceptions import ValidationError
from rest_framework.generics import GenericAPIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from common.dates import start_of_day
from common.tenancy import TenantRequest
from permissions.drf import HasTenantPermission, IsTenantMember


class TenantAPIMixin(APIView):
    """Para qualquer view que atua dentro de uma empresa: resolve a empresa e confere a permissão do papel.

    As subclasses definem `tenant_permissions` (ver `HasTenantPermission`).
    """

    permission_classes = [IsAuthenticated, IsTenantMember, HasTenantPermission]
    tenant_permissions: dict[str, str] = {}
    request: TenantRequest


class TenantScopedMixin(TenantAPIMixin, GenericAPIView):
    """Para viewsets sobre um `TenantScopedModel`. Deve ser a primeira classe base:

        class CustomerViewSet(TenantScopedMixin, viewsets.ModelViewSet): ...

    As consultas são filtradas por `request.tenant` e os registros novos são gravados nela.
    Os serializers não podem expor `tenant` como campo gravável.
    """

    def get_queryset(self) -> QuerySet:
        return super().get_queryset().filter(tenant=self.request.tenant)

    def perform_create(self, serializer):
        serializer.save(tenant=self.request.tenant)


def uuid_param(request, name):
    """Lê um UUID opcional da query string; valor malformado vira 400, não 500."""
    value = request.query_params.get(name)
    if not value:
        return None
    try:
        return uuid.UUID(value)
    except ValueError:
        raise ValidationError({name: "UUID inválido."}) from None


def date_param(request, name, required=False):
    """Lê uma data `AAAA-MM-DD` da query string; formato errado vira 400, não 500."""
    value = request.query_params.get(name)
    if not value:
        if required:
            raise ValidationError({name: "Obrigatório (AAAA-MM-DD)."})
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        raise ValidationError({name: "Data inválida (AAAA-MM-DD)."}) from None


def requested_period(request):
    """`?date_from=` e `?date_to=` (inclusivos, no fuso da empresa) como instantes
    `(início, fim exclusivo)`; cada ponta é None quando não foi informada."""
    tz = request.tenant.tzinfo
    date_from = date_param(request, "date_from")
    date_to = date_param(request, "date_to")
    return (
        start_of_day(date_from, tz) if date_from else None,
        start_of_day(date_to + timedelta(days=1), tz) if date_to else None,
    )


def search_documents(queryset, request):
    """`?q=` em orçamentos e OS: dígitos buscam o número do documento (ou, a partir de 4
    dígitos, o telefone do cliente); texto busca o nome do cliente."""
    q = request.query_params.get("q", "").strip()
    if not q:
        return queryset
    digits = "".join(ch for ch in q if ch.isdigit())
    if digits and digits == q.lstrip("#").strip():
        match = Q(number=int(digits)) if len(digits) <= 9 else Q(pk__in=[])
        if len(digits) >= 4:  # poucos dígitos são número de documento, não telefone
            match |= Q(customer__phone__contains=digits)
        return queryset.filter(match)
    return queryset.filter(customer__full_name__icontains=q)
