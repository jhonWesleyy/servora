import uuid

from django.db.models import Q, QuerySet
from rest_framework.exceptions import ValidationError
from rest_framework.generics import GenericAPIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from common.tenancy import TenantRequest
from permissions.drf import HasTenantPermission, IsTenantMember


class TenantAPIMixin(APIView):
    """For any view acting inside a tenant: resolves the tenant and checks role permissions.

    Subclasses set `tenant_permissions` (see `HasTenantPermission`).
    """

    permission_classes = [IsAuthenticated, IsTenantMember, HasTenantPermission]
    tenant_permissions: dict[str, str] = {}
    request: TenantRequest


class TenantScopedMixin(TenantAPIMixin, GenericAPIView):
    """For viewsets over a `TenantScopedModel`. List it first in the bases:

        class CustomerViewSet(TenantScopedMixin, viewsets.ModelViewSet): ...

    Querysets are filtered to `request.tenant`, and new rows are saved into it.
    Serializers must not expose `tenant` as a writable field.
    """

    def get_queryset(self) -> QuerySet:
        return super().get_queryset().filter(tenant=self.request.tenant)

    def perform_create(self, serializer):
        serializer.save(tenant=self.request.tenant)


def uuid_param(request, name):
    """Read an optional UUID query param; a malformed value is a 400, not a 500."""
    value = request.query_params.get(name)
    if not value:
        return None
    try:
        return uuid.UUID(value)
    except ValueError:
        raise ValidationError({name: "UUID inválido."}) from None


def search_documents(queryset, request):
    """`?q=` on quotes/work orders: digits match the document number (or, from 4 digits on,
    the customer's phone); text matches the customer's name."""
    q = request.query_params.get("q", "").strip()
    if not q:
        return queryset
    digits = "".join(ch for ch in q if ch.isdigit())
    if digits and digits == q.lstrip("#").strip():
        match = Q(number=int(digits)) if len(digits) <= 9 else Q(pk__in=[])
        if len(digits) >= 4:  # a few digits are a document number, not a phone
            match |= Q(customer__phone__contains=digits)
        return queryset.filter(match)
    return queryset.filter(customer__full_name__icontains=q)
