import re

from rest_framework import generics, serializers

from audit.services import record
from common.views import TenantAPIMixin
from tenants.models import Tenant


class TenantSerializer(serializers.ModelSerializer):
    class Meta:
        model = Tenant
        fields = ["id", "name", "slug", "niche", "timezone", "settings", "created_at"]
        read_only_fields = ["id", "slug", "niche", "created_at"]

    def validate_settings(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Configurações inválidas.")
        accent = value.get("accent_color")
        # Rendered into the stylesheet by the frontend: plain #RRGGBB only.
        if accent is not None and not (isinstance(accent, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", accent)):
            raise serializers.ValidationError({"accent_color": "Use uma cor no formato #RRGGBB."})
        return value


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
