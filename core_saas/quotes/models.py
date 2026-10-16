from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone

from common.documents import LineItem, PricedDocument, document_constraints, line_item_constraints


class QuoteStatus(models.TextChoices):
    DRAFT = "draft", "Rascunho"
    SENT = "sent", "Enviado"
    APPROVED = "approved", "Aprovado"
    REJECTED = "rejected", "Recusado"
    CONVERTED = "converted", "Convertido em OS"


ALLOWED_TRANSITIONS = {
    QuoteStatus.DRAFT: {QuoteStatus.SENT},
    QuoteStatus.SENT: {QuoteStatus.APPROVED, QuoteStatus.REJECTED, QuoteStatus.DRAFT},
    QuoteStatus.REJECTED: {QuoteStatus.DRAFT},
    QuoteStatus.APPROVED: {QuoteStatus.CONVERTED},
}


class Quote(PricedDocument):
    """Orçamento. Editable only as a draft; `revise` brings a sent/rejected quote back to draft."""

    customer = models.ForeignKey("crm.Customer", on_delete=models.PROTECT, related_name="quotes")
    status = models.CharField(max_length=10, choices=QuoteStatus.choices, default=QuoteStatus.DRAFT)
    valid_until = models.DateField(null=True, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    decided_at = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["-number"]
        constraints = document_constraints("quote")

    def __str__(self):
        return f"Orçamento #{self.number}"

    @property
    def is_expired(self):
        """Expiry is computed, not stored: a sent quote past `valid_until` can't be approved."""
        if self.status != QuoteStatus.SENT or self.valid_until is None:
            return False
        return self.valid_until < timezone.localdate(timezone=self.tenant.tzinfo)

    def transition_to(self, status, reason=""):
        if status not in ALLOWED_TRANSITIONS.get(self.status, set()):
            raise ValidationError(f"Não é possível mudar de '{self.status}' para '{status}'.")
        if status == QuoteStatus.SENT and not QuoteItem.objects.filter(quote=self).exists():
            raise ValidationError("Adicione ao menos um item antes de enviar.")
        if status == QuoteStatus.APPROVED and self.is_expired:
            raise ValidationError("Orçamento vencido. Revise a validade antes de aprovar.")

        self.status = status
        if status == QuoteStatus.SENT:
            self.sent_at = timezone.now()
        elif status in (QuoteStatus.APPROVED, QuoteStatus.REJECTED):
            self.decided_at = timezone.now()
            self.rejection_reason = reason if status == QuoteStatus.REJECTED else ""
        elif status == QuoteStatus.DRAFT:
            self.sent_at = self.decided_at = None
            self.rejection_reason = ""


class QuoteItem(LineItem):
    quote = models.ForeignKey(Quote, on_delete=models.CASCADE, related_name="items")

    class Meta(LineItem.Meta):
        constraints = line_item_constraints("quote_item")
