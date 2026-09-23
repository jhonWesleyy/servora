from rest_framework import generics, serializers

from audit.services import record
from common.views import TenantAPIMixin
from tenants.models import Tenant


class TenantSerializer(serializers.ModelSerializer):
    class Meta:
        model = Tenant
        fields = ["id", "name", "slug", "niche", "timezone", "settings", "created_at"]
        read_only_fields = ["id", "slug", "niche", "created_at"]


class CurrentTenantView(TenantAPIMixin, generics.RetrieveUpdateAPIView):
    """The tenant selected by the `X-Tenant-ID` header."""

    serializer_class = TenantSerializer
    tenant_permissions = {"read": "tenant.view", "write": "tenant.manage"}
    http_method_names = ["get", "patch", "head", "options"]

    def get_object(self):
        return self.request.tenant

    def perform_update(self, serializer):
        tenant = serializer.save()
        record("tenant.updated", target=tenant, changes=serializer.validated_data, request=self.request)
