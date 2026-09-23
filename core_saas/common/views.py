from rest_framework.permissions import IsAuthenticated

from permissions.drf import HasTenantPermission, IsTenantMember


class TenantAPIMixin:
    """For any view acting inside a tenant: resolves the tenant and checks role permissions.

    Subclasses set `tenant_permissions` (see `HasTenantPermission`).
    """

    permission_classes = [IsAuthenticated, IsTenantMember, HasTenantPermission]
    tenant_permissions: dict[str, str] = {}


class TenantScopedMixin(TenantAPIMixin):
    """For viewsets over a `TenantScopedModel`. List it first in the bases:

        class CustomerViewSet(TenantScopedMixin, viewsets.ModelViewSet): ...

    Querysets are filtered to `request.tenant`, and new rows are saved into it.
    Serializers must not expose `tenant` as a writable field.
    """

    def get_queryset(self):
        return super().get_queryset().for_tenant(self.request.tenant)

    def perform_create(self, serializer):
        serializer.save(tenant=self.request.tenant)
