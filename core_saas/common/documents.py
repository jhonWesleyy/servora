"""Shared structure for priced documents with line items (quotes, work orders)."""

from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q

from common.models import TenantScopedModel

CENTS = Decimal("0.01")


class PricedDocument(TenantScopedModel):
    """`number` is sequential per tenant (see `tenants.sequences.next_number`).

    `subtotal` and `total` are stored for listing/reporting and always
    recomputed from the items by `recalculate()`; clients never set them.
    """

    number = models.PositiveIntegerField(editable=False)
    notes = models.TextField(blank=True)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=0, editable=False)
    discount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    total = models.DecimalField(max_digits=12, decimal_places=2, default=0, editable=False)

    class Meta:
        abstract = True

    def recalculate(self, items):
        self.subtotal = sum((item.total for item in items), Decimal(0)).quantize(CENTS)
        if self.discount > self.subtotal:
            raise ValidationError({"discount": "O desconto não pode ser maior que o subtotal."})
        self.total = self.subtotal - self.discount


class LineItem(TenantScopedModel):
    """A priced line. `service` is optional: free-text items (parts, extras) are allowed."""

    service = models.ForeignKey("scheduling.Service", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    description = models.CharField(max_length=200)
    quantity = models.DecimalField(max_digits=10, decimal_places=2)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        abstract = True
        ordering = ["position"]

    def __str__(self):
        return f"{self.quantity} x {self.description}"

    @property
    def total(self):
        return (self.quantity * self.unit_price).quantize(CENTS)


def document_constraints(prefix):
    """Constraints every concrete `PricedDocument` should declare."""
    return [
        models.UniqueConstraint(fields=["tenant", "number"], name=f"unique_{prefix}_number_per_tenant"),
        models.CheckConstraint(condition=Q(discount__gte=0), name=f"{prefix}_discount_not_negative"),
    ]


def line_item_constraints(prefix):
    return [
        models.CheckConstraint(condition=Q(quantity__gt=0), name=f"{prefix}_quantity_positive"),
        models.CheckConstraint(condition=Q(unit_price__gte=0), name=f"{prefix}_unit_price_not_negative"),
    ]
