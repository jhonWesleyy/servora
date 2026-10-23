"""Endereços de atendimento: endereço principal e a regra de que visitas e documentos
só usam endereços ativos do próprio cliente."""

from django.core.exceptions import ValidationError
from django.db import transaction

from crm.models import Address, Customer


def primary_address(customer):
    """O endereço principal do cliente (sempre ativo), ou None."""
    if customer is None:
        return None
    return Address.objects.filter(customer=customer, is_primary=True).first()


def save_address(address):
    """Grava o endereço mantendo um, e só um, endereço principal entre os ativos do cliente.

    Marcar como principal tira a marca do anterior; desativar o principal passa a marca
    para o endereço ativo mais antigo; o primeiro endereço ativo vira principal sozinho.
    """
    with transaction.atomic():
        # Trava o cliente: dois cadastros simultâneos não podem escolher principais diferentes.
        Customer.objects.select_for_update().get(pk=address.customer_id)
        siblings = Address.objects.filter(customer_id=address.customer_id).exclude(pk=address.pk)
        if not address.is_active:
            address.is_primary = False
        elif address.is_primary:
            siblings.filter(is_primary=True).update(is_primary=False)
        elif not siblings.filter(is_primary=True).exists():
            address.is_primary = True
        address.save()
        if not address.is_active and not siblings.filter(is_primary=True).exists():
            successor = siblings.filter(is_active=True).order_by("created_at").first()
            if successor is not None:
                successor.is_primary = True
                successor.save(update_fields=["is_primary", "updated_at"])
    return address


def check_address(address, customer, *, field="address"):
    """Recusa endereço de outro cliente ou desativado. `None` (sem endereço) é aceito."""
    if address is None:
        return
    if address.customer_id != customer.pk:
        raise ValidationError({field: "Este endereço é de outro cliente."})
    if not address.is_active:
        raise ValidationError({field: "Este endereço está desativado. Escolha outro ou reative-o na ficha do cliente."})


def resolve_address(attrs, instance, *, fallback=None):
    """Define o endereço final de uma visita ou documento a partir dos dados recebidos.

    Sem endereço informado, uma criação (ou uma troca de cliente) usa `fallback` ou o
    principal do cliente; um endereço informado é conferido com `check_address`.
    """
    customer = attrs.get("customer", getattr(instance, "customer", None))
    customer_changed = instance is not None and customer != instance.customer
    if "address" in attrs:
        check_address(attrs["address"], customer)
    elif instance is None or customer_changed:
        usable = fallback is not None and fallback.is_active and fallback.customer_id == customer.pk
        attrs["address"] = fallback if usable else primary_address(customer)
    return attrs
