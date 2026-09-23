"""Tenant roles and the module permissions each one grants.

Permissions are `<module>.<action>` codes. Roles are fixed in code for now;
move them to the database when tenants need custom roles.
"""

from django.db import models


class Role(models.TextChoices):
    OWNER = "owner", "Proprietário"
    ADMIN = "admin", "Administrador"
    STAFF = "staff", "Equipe"


ALL = "*"

ROLE_PERMISSIONS: dict[str, frozenset[str]] = {
    Role.OWNER: frozenset({ALL}),
    Role.ADMIN: frozenset({"tenant.view", "tenant.manage", "members.view", "members.manage"}),
    Role.STAFF: frozenset({"tenant.view"}),
}


def role_has_permission(role: str, code: str) -> bool:
    granted = ROLE_PERMISSIONS.get(role, frozenset())
    return ALL in granted or code in granted
