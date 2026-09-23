from rest_framework import serializers


class TenantPrimaryKeyRelatedField(serializers.PrimaryKeyRelatedField):
    """Accepts only rows from `request.tenant`.

    Use it for every writable FK/M2M to a `TenantScopedModel`; a plain
    `PrimaryKeyRelatedField` would let a client link another tenant's rows.
    """

    def get_queryset(self):
        return super().get_queryset().for_tenant(self.context["request"].tenant)
