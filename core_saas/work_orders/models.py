from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone

from common.documents import LineItem, PricedDocument, document_constraints, line_item_constraints
from common.models import TenantScopedModel


class WorkOrderStatus(models.TextChoices):
    OPEN = "open", "Aberta"
    IN_PROGRESS = "in_progress", "Em execução"
    ON_HOLD = "on_hold", "Pausada"
    COMPLETED = "completed", "Concluída"
    CANCELLED = "cancelled", "Cancelada"


ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    WorkOrderStatus.OPEN: {
        WorkOrderStatus.IN_PROGRESS,
        WorkOrderStatus.ON_HOLD,
        WorkOrderStatus.COMPLETED,
        WorkOrderStatus.CANCELLED,
    },
    WorkOrderStatus.IN_PROGRESS: {WorkOrderStatus.ON_HOLD, WorkOrderStatus.COMPLETED, WorkOrderStatus.CANCELLED},
    WorkOrderStatus.ON_HOLD: {WorkOrderStatus.IN_PROGRESS, WorkOrderStatus.CANCELLED},
}

CLOSED_STATUSES = (WorkOrderStatus.COMPLETED, WorkOrderStatus.CANCELLED)


class WorkOrder(PricedDocument):
    """Ordem de serviço. Criada direto ou a partir de um orçamento aprovado."""

    customer = models.ForeignKey("crm.Customer", on_delete=models.PROTECT, related_name="work_orders")
    quote = models.OneToOneField(
        "quotes.Quote", null=True, blank=True, on_delete=models.PROTECT, related_name="work_order", editable=False
    )
    assigned_to = models.ForeignKey(
        "scheduling.Professional", null=True, blank=True, on_delete=models.PROTECT, related_name="work_orders"
    )
    status = models.CharField(max_length=12, choices=WorkOrderStatus.choices, default=WorkOrderStatus.OPEN)
    scheduled_for = models.DateField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-number"]
        constraints = document_constraints("work_order")

    def __str__(self):
        return f"OS #{self.number}"

    @property
    def is_closed(self):
        return self.status in CLOSED_STATUSES

    def transition_to(self, status):
        if status not in ALLOWED_TRANSITIONS.get(self.status, set()):
            raise ValidationError(f"Não é possível mudar de '{self.status}' para '{status}'.")
        self.status = status
        now = timezone.now()
        if status == WorkOrderStatus.IN_PROGRESS and self.started_at is None:
            self.started_at = now
        elif status == WorkOrderStatus.COMPLETED:
            self.completed_at = now
        elif status == WorkOrderStatus.CANCELLED:
            self.cancelled_at = now


class WorkOrderItem(LineItem):
    work_order = models.ForeignKey(WorkOrder, on_delete=models.CASCADE, related_name="items")

    class Meta(LineItem.Meta):
        constraints = line_item_constraints("work_order_item")


class WorkOrderHistory(TenantScopedModel):
    """Linha do tempo de situações mostrada à empresa. (O registro de auditoria é a trilha de segurança.)"""

    work_order = models.ForeignKey(WorkOrder, on_delete=models.CASCADE, related_name="history")
    from_status = models.CharField(max_length=12, blank=True)
    to_status = models.CharField(max_length=12)
    note = models.CharField(max_length=500, blank=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["created_at"]
        verbose_name_plural = "work order history"
