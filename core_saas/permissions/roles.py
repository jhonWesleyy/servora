"""Papéis dentro da empresa e as permissões de módulo de cada um.

Permissões são códigos `<módulo>.<ação>`. Os papéis ficam fixos no código por
enquanto; passam para o banco quando as empresas precisarem de papéis próprios.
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
            "conversations.view",
            "conversations.reply",
        }
    ),
    # Recepção e profissionais: o dia a dia de clientes, horários, orçamentos e OS,
    # mas não o catálogo de serviços, os profissionais nem o expediente.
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
            "conversations.view",
            "conversations.reply",
        }
    ),
}


def role_has_permission(role: str, code: str) -> bool:
    granted = ROLE_PERMISSIONS.get(role, frozenset())
    return ALL in granted or code in granted


# Todo código concedido explicitamente por algum papel; o curinga do proprietário vira esta lista.
KNOWN_PERMISSIONS: frozenset[str] = frozenset().union(*(codes - {ALL} for codes in ROLE_PERMISSIONS.values()))


def permissions_for(role: str) -> list[str]:
    """Códigos concretos de um papel, para o cliente adaptar a interface (a API confere em toda requisição)."""
    granted = ROLE_PERMISSIONS.get(role, frozenset())
    return sorted(KNOWN_PERMISSIONS if ALL in granted else granted)
