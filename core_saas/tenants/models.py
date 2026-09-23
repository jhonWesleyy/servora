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
    except (ZoneInfoNotFoundError, ValueError):
        raise ValidationError("Fuso horário inválido.") from None


class Tenant(BaseModel):
    """A customer company. Every business row belongs to exactly one tenant."""

    name = models.CharField(max_length=150)
    slug = models.SlugField(max_length=80, unique=True)
    niche = models.CharField(max_length=20, choices=Niche.choices, default=Niche.BARBERSHOP)
    # Working hours and availability are interpreted in this zone.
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
