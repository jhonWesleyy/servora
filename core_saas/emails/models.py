from django.db import models
from django.utils import timezone

from common.models import BaseModel


class OutgoingEmail(BaseModel):
    """Um e-mail na fila de saída (ADR 0007).

    Gravado na mesma transação da ação que o originou, então nunca se perde um e-mail de
    uma ação que deu certo, nem sai e-mail de uma que foi desfeita. O corpo leva links com
    token (convite, senha); por isso é apagado assim que o e-mail sai ou desiste de sair.
    """

    class Status(models.TextChoices):
        QUEUED = "queued", "Na fila"
        SENT = "sent", "Enviado"
        FAILED = "failed", "Não enviado"

    # Código com pontos de quem originou, ex.: `identity.invitation` (filtro no admin).
    kind = models.CharField(max_length=60)
    to = models.EmailField()
    subject = models.CharField(max_length=200)
    body_text = models.TextField(blank=True)
    body_html = models.TextField(blank=True)
    tenant = models.ForeignKey("tenants.Tenant", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.QUEUED)
    attempts = models.PositiveSmallIntegerField(default=0)
    next_attempt_at = models.DateTimeField(default=timezone.now)
    sent_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=500, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status", "next_attempt_at"], name="email_due_idx")]

    def __str__(self):
        return f"{self.kind} → {self.to} ({self.status})"
