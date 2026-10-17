"""Descobre em qual empresa (tenant) uma requisição atua.

O cliente informa a empresa no cabeçalho `X-Tenant-ID`, mas o servidor só aceita
quando o usuário autenticado tem vínculo ativo nela. O cabeçalho sozinho nunca
dá acesso.
"""

import uuid

from rest_framework.request import Request

from identity.models import Membership
from tenants.models import Tenant

TENANT_HEADER = "X-Tenant-ID"


class TenantRequest(Request):
    """Só para o verificador de tipos: uma requisição do DRF depois de `IsTenantMember`."""

    tenant: Tenant
    membership: Membership


def resolve_membership(request):
    """Devolve o vínculo (`Membership`) ativo do usuário na empresa pedida, ou None."""
    user = request.user
    if not user or not user.is_authenticated:
        return None
    try:
        tenant_id = uuid.UUID(request.headers.get(TENANT_HEADER, ""))
    except ValueError:
        return None
    return (
        Membership.objects.select_related("tenant")
        .filter(user=user, tenant_id=tenant_id, is_active=True, tenant__is_active=True)
        .first()
    )
