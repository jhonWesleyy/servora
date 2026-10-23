from decimal import Decimal

from django.db import transaction
from rest_framework import serializers

from common.serializers import TenantPrimaryKeyRelatedField
from crm.addresses import resolve_address
from crm.models import Address
from scheduling.models import Service
from tenants.sequences import next_number


class LineItemSerializer(serializers.ModelSerializer):
    """Os itens são gravados como lista inteira junto com o documento.

    `description` e `unit_price` vêm, por padrão, do nome e do preço do serviço.
    As subclasses definem `Meta.model`.
    """

    service = TenantPrimaryKeyRelatedField(queryset=Service.objects.all(), required=False, allow_null=True)
    description = serializers.CharField(max_length=200, required=False)
    quantity = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"))
    unit_price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal(0), required=False)
    total = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        fields = ["id", "service", "description", "quantity", "unit_price", "total"]
        read_only_fields = ["id"]

    def validate(self, attrs):
        service = attrs.get("service")
        if service is not None:
            attrs.setdefault("description", service.name)
            attrs.setdefault("unit_price", service.price)
        missing = {"description", "unit_price"} - attrs.keys()
        if missing:
            raise serializers.ValidationError(
                {field: "Obrigatório quando o item não tem serviço." for field in sorted(missing)}
            )
        return attrs


class PricedDocumentSerializer(serializers.ModelSerializer):
    """Cria/atualiza um `PricedDocument` junto com seus itens e totais.

    As subclasses declaram `items = <ItemSerializer>(many=True, ...)` e definem
    `sequence_key` e `item_parent_field` (a FK do item para o documento).
    """

    sequence_key: str
    item_parent_field: str

    # Sem endereço informado, o documento novo usa o endereço principal do cliente.
    address = TenantPrimaryKeyRelatedField(queryset=Address.objects.all(), required=False, allow_null=True)
    address_summary = serializers.CharField(source="address.summary", read_only=True, default=None)

    def validate(self, attrs):
        return resolve_address(attrs, self.instance)

    def create(self, validated_data):
        items = validated_data.pop("items", [])
        tenant = validated_data["tenant"]
        with transaction.atomic():
            document = self.Meta.model(number=next_number(tenant, self.sequence_key), **validated_data)
            self._save_with_items(document, items)
        return document

    def update(self, instance, validated_data):
        items = validated_data.pop("items", None)
        for field, value in validated_data.items():
            setattr(instance, field, value)
        with transaction.atomic():
            self._save_with_items(instance, items)
        return instance

    def _save_with_items(self, document, items_data):
        """Substitui os itens quando `items_data` vem preenchido; recalcula os totais sempre."""
        item_model = self.Meta.model._meta.get_field("items").related_model
        assert item_model is not None and not isinstance(item_model, str)
        if items_data is None:
            items = list(document.items.all()) if document.pk else []
        else:
            items = [
                item_model(tenant=document.tenant, position=position, **data)
                for position, data in enumerate(items_data)
            ]
        document.recalculate(items)
        document.save()
        if items_data is not None:
            item_model.objects.filter(**{self.item_parent_field: document}).delete()
            for item in items:
                setattr(item, self.item_parent_field, document)
            item_model.objects.bulk_create(items)
