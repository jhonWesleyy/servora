from rest_framework.permissions import SAFE_METHODS, BasePermission

from common.tenancy import TENANT_HEADER, resolve_membership
from permissions.roles import role_has_permission


class IsTenantMember(BasePermission):
    """Resolves the request's tenant and sets `request.tenant` / `request.membership`."""

    message = f"Cabeçalho {TENANT_HEADER} ausente, inválido ou sem acesso a esta empresa."

    def has_permission(self, request, view):
        membership = resolve_membership(request)
        if membership is None:
            return False
        # Dynamic attributes typed by `common.tenancy.TenantRequest`.
        request.membership = membership  # pyright: ignore[reportAttributeAccessIssue]
        request.tenant = membership.tenant  # pyright: ignore[reportAttributeAccessIssue]
        return True


class HasTenantPermission(BasePermission):
    """Checks the member's role against `view.tenant_permissions`.

    `tenant_permissions` maps "read" (safe methods) and "write" (the rest) to a
    permission code, e.g. `{"read": "members.view", "write": "members.manage"}`.
    Must run after `IsTenantMember`.
    """

    message = "Seu papel nesta empresa não permite esta ação."

    def has_permission(self, request, view):
        kind = "read" if request.method in SAFE_METHODS else "write"
        # A view without `tenant_permissions` denies everything rather than erroring.
        code = getattr(view, "tenant_permissions", {}).get(kind)
        membership = request.membership  # pyright: ignore[reportAttributeAccessIssue]
        return code is not None and role_has_permission(membership.role, code)
