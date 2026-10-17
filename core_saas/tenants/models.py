from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.core.exceptions import ValidationError
from django.db import models

from common.models import BaseModel


class Niche(models.TextChoices):
    BARBERSHOP = "barbershop", "Barbearia"
    CLINIC = "clinic", "Clínica"
    SALON = "salon", "Salão"
    AESTHETICS = "aesthetics", "Estética"
    WORKSHOP = "workshop", "Oficina"
    CONSULTING = "consulting", "Consultoria"
    SCHOOL = "school", "Escola"
    OTHER = "other", "Outro"


def validate_timezone(value):
    try:
        ZoneInfo(value)
    except ZoneInfoNotFoundError, ValueError:
        raise ValidationError("Fuso horário inválido.") from None


class Tenant(BaseModel):
    """Uma empresa cliente. Todo registro de negócio pertence a exatamente uma empresa."""

    name = models.CharField(max_length=150)
    slug = models.SlugField(max_length=80, unique=True)
    niche = models.CharField(max_length=20, choices=Niche.choices, default=Niche.BARBERSHOP)
    # Expediente e disponibilidade são interpretados neste fuso.
    timezone = models.CharField(max_length=64, default="America/Sao_Paulo", validators=[validate_timezone])
    is_active = models.BooleanField(default=True)
    settings = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name

    @property
    def tzinfo(self):
        return ZoneInfo(self.timezone)


class TenantSequence(models.Model):
    """Contadores por empresa para os números que as pessoas veem (orçamento #12, OS #34)."""

    tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE, related_name="+")
    key = models.CharField(max_length=50)
    value = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["tenant", "key"], name="unique_sequence_per_tenant")]

    def __str__(self):
        return f"{self.tenant} {self.key}={self.value}"
