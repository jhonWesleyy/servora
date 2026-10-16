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
    Role.ADMIN: frozenset(
        {
            "tenant.view",
            "tenant.manage",
            "members.view",
            "members.manage",
            "crm.view",
            "crm.manage",
            "scheduling.view",
            "scheduling.manage",
            "scheduling.configure",
            "quotes.view",
            "quotes.manage",
            "work_orders.view",
            "work_orders.manage",
        }
    ),
    # Front desk and professionals: day-to-day customers, appointments, quotes
    # and work orders, but not the service catalog, professionals or working hours.
    Role.STAFF: frozenset(
        {
            "tenant.view",
            "crm.view",
            "crm.manage",
            "scheduling.view",
            "scheduling.manage",
            "quotes.view",
            "quotes.manage",
            "work_orders.view",
            "work_orders.manage",
        }
    ),
}


def role_has_permission(role: str, code: str) -> bool:
    granted = ROLE_PERMISSIONS.get(role, frozenset())
    return ALL in granted or code in granted


# Every code some role grants explicitly; the owner's wildcard expands to these.
KNOWN_PERMISSIONS: frozenset[str] = frozenset().union(*(codes - {ALL} for codes in ROLE_PERMISSIONS.values()))


def permissions_for(role: str) -> list[str]:
    """Concrete codes for a role, for clients that adapt the UI (the API still checks every request)."""
    granted = ROLE_PERMISSIONS.get(role, frozenset())
    return sorted(KNOWN_PERMISSIONS if ALL in granted else granted)
