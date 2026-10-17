from django.db import transaction
from django.db.models import F

from tenants.models import TenantSequence


def next_number(tenant, key):
    """Próximo valor do contador `key` da empresa, seguro com requisições simultâneas.

    O UPDATE trava a linha do contador até o fim da transação, então chamadas
    simultâneas ficam em fila e os números nunca se repetem.
    """
    with transaction.atomic():
        TenantSequence.objects.get_or_create(tenant=tenant, key=key)
        TenantSequence.objects.filter(tenant=tenant, key=key).update(value=F("value") + 1)
        return TenantSequence.objects.values_list("value", flat=True).get(tenant=tenant, key=key)
