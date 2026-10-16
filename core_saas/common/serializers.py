from rest_framework import serializers


class TenantPrimaryKeyRelatedField(serializers.PrimaryKeyRelatedField):
    """Accepts only rows from `request.tenant`.

    Use it for every writable FK/M2M to a `TenantScopedModel`; a plain
    `PrimaryKeyRelatedField` would let a client link another tenant's rows.
    """

    def get_queryset(self):
        queryset = super().get_queryset()
        assert queryset is not None, "TenantPrimaryKeyRelatedField needs a queryset"
        return queryset.filter(tenant=self.context["request"].tenant)
