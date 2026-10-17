from rest_framework import serializers


class TenantPrimaryKeyRelatedField(serializers.PrimaryKeyRelatedField):
    """Aceita só registros de `request.tenant`.

    Use em toda FK/M2M gravável para um `TenantScopedModel`; um
    `PrimaryKeyRelatedField` comum deixaria o cliente ligar registros de outra empresa.
    """

    def get_queryset(self):
        queryset = super().get_queryset()
        assert queryset is not None, "TenantPrimaryKeyRelatedField needs a queryset"
        return queryset.filter(tenant=self.context["request"].tenant)
