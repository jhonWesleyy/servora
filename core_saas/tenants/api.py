import json
import re

from rest_framework import generics, serializers

from audit.services import record
from common.views import TenantAPIMixin
from tenants.models import Tenant

MAX_SETTINGS_BYTES = 10_000


class TenantSerializer(serializers.ModelSerializer):
    class Meta:
        model = Tenant
        fields = ["id", "name", "slug", "niche", "timezone", "settings", "created_at"]
        read_only_fields = ["id", "slug", "niche", "created_at"]

    def validate_settings(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Configurações inválidas.")
        # JSON livre, mas pequeno: são preferências de tela, não um lugar para guardar dados.
        if len(json.dumps(value)) > MAX_SETTINGS_BYTES:
            raise serializers.ValidationError("Configurações grandes demais.")
        accent = value.get("accent_color")
        # O frontend coloca o valor na folha de estilo: só #RRGGBB puro.
        if accent is not None and not (isinstance(accent, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", accent)):
            raise serializers.ValidationError({"accent_color": "Use uma cor no formato #RRGGBB."})
        return value


class CurrentTenantView(TenantAPIMixin, generics.RetrieveUpdateAPIView):
    """A empresa escolhida pelo cabeçalho `X-Tenant-ID`."""

    serializer_class = TenantSerializer
    tenant_permissions = {"read": "tenant.view", "write": "tenant.manage"}
    http_method_names = ["get", "patch", "head", "options"]

    def get_object(self):
        return self.request.tenant

    def perform_update(self, serializer):
        tenant = serializer.save()
        record("tenant.updated", target=tenant, changes=serializer.validated_data, request=self.request)
