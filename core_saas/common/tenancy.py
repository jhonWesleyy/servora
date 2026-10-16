"""Resolves which tenant an API request acts on.

The client names the tenant in the `X-Tenant-ID` header, but the server only
accepts it when the authenticated user has an active membership in that
tenant. The header alone never grants access.
"""

import uuid

from rest_framework.request import Request

from identity.models import Membership
from tenants.models import Tenant

TENANT_HEADER = "X-Tenant-ID"


class TenantRequest(Request):
    """For type checkers only: a DRF request after `IsTenantMember` has run."""

    tenant: Tenant
    membership: Membership


def resolve_membership(request):
    """Return the user's active `Membership` for the requested tenant, or None."""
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
