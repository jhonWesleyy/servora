from django.db import transaction
from django.db.models import F

from tenants.models import TenantSequence


def next_number(tenant, key):
    """Next value of the tenant's `key` counter, safe under concurrent requests.

    The UPDATE locks the counter row until the surrounding transaction ends, so
    concurrent callers are serialized and numbers never repeat.
    """
    with transaction.atomic():
        TenantSequence.objects.get_or_create(tenant=tenant, key=key)
        TenantSequence.objects.filter(tenant=tenant, key=key).update(value=F("value") + 1)
        return TenantSequence.objects.values_list("value", flat=True).get(tenant=tenant, key=key)
