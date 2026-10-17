from rest_framework.permissions import SAFE_METHODS, BasePermission

from common.tenancy import TENANT_HEADER, resolve_membership
from permissions.roles import role_has_permission


class IsTenantMember(BasePermission):
    """Resolve a empresa da requisição e define `request.tenant` / `request.membership`."""

    message = f"Cabeçalho {TENANT_HEADER} ausente, inválido ou sem acesso a esta empresa."

    def has_permission(self, request, view):
        membership = resolve_membership(request)
        if membership is None:
            return False
        # Atributos dinâmicos, tipados em `common.tenancy.TenantRequest`.
        request.membership = membership  # pyright: ignore[reportAttributeAccessIssue]
        request.tenant = membership.tenant  # pyright: ignore[reportAttributeAccessIssue]
        return True


class HasTenantPermission(BasePermission):
    """Confere o papel do membro contra `view.tenant_permissions`.

    `tenant_permissions` associa "read" (métodos seguros) e "write" (os demais) a um
    código de permissão, ex.: `{"read": "members.view", "write": "members.manage"}`.
    Precisa rodar depois de `IsTenantMember`.
    """

    message = "Seu papel nesta empresa não permite esta ação."

    def has_permission(self, request, view):
        kind = "read" if request.method in SAFE_METHODS else "write"
        # Uma view sem `tenant_permissions` nega tudo em vez de dar erro.
        code = getattr(view, "tenant_permissions", {}).get(kind)
        membership = request.membership  # pyright: ignore[reportAttributeAccessIssue]
        return code is not None and role_has_permission(membership.role, code)
