import uuid

from django.db import models


class BaseModel(models.Model):
    """Chave primária UUID e datas de criação/alteração, comuns a todo modelo do Core.

    UUIDs podem ser expostos ao frontend e ao serviço de Messaging & AI com segurança.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class TenantScopedQuerySet(models.QuerySet):
    def for_tenant(self, tenant) -> TenantScopedQuerySet:
        return self.filter(tenant=tenant)


class TenantScopedManager(models.Manager):
    # Explícito (em vez de `QuerySet.as_manager()`) para o verificador de tipos enxergar `for_tenant`.
    def get_queryset(self) -> TenantScopedQuerySet:
        return TenantScopedQuerySet(self.model, using=self._db)

    def for_tenant(self, tenant) -> TenantScopedQuerySet:
        return self.get_queryset().for_tenant(tenant)


class TenantScopedModel(BaseModel):
    """Base de toda tabela de negócio: `tenant_id` é obrigatório.

    O manager padrão é propositalmente sem filtro (admin, migrações, tarefas
    internas). Código que atende requisições deve passar por `for_tenant()` ou por
    `common.views.TenantScopedMixin`, que aplica o filtro automaticamente.
    """

    tenant = models.ForeignKey("tenants.Tenant", on_delete=models.PROTECT, related_name="+")

    objects = TenantScopedManager()

    class Meta:
        abstract = True
