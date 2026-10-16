import uuid

from django.db import models


class BaseModel(models.Model):
    """UUID primary key and timestamps, shared by every Core SaaS model.

    UUIDs are safe to expose to the frontend and to the Messaging & AI service.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class TenantScopedQuerySet(models.QuerySet):
    def for_tenant(self, tenant) -> "TenantScopedQuerySet":
        return self.filter(tenant=tenant)


class TenantScopedManager(models.Manager):
    # Explicit (instead of `QuerySet.as_manager()`) so type checkers see `for_tenant`.
    def get_queryset(self) -> TenantScopedQuerySet:
        return TenantScopedQuerySet(self.model, using=self._db)

    def for_tenant(self, tenant) -> TenantScopedQuerySet:
        return self.get_queryset().for_tenant(tenant)


class TenantScopedModel(BaseModel):
    """Base for every business table: `tenant_id` is mandatory.

    The default manager is intentionally unscoped (admin, migrations, internal
    jobs). Request-facing code must go through `for_tenant()` or
    `common.views.TenantScopedMixin`, which applies it automatically.
    """

    tenant = models.ForeignKey("tenants.Tenant", on_delete=models.PROTECT, related_name="+")

    objects = TenantScopedManager()

    class Meta:
        abstract = True
