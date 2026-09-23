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


class Tenant(BaseModel):
    """A customer company. Every business row belongs to exactly one tenant."""

    name = models.CharField(max_length=150)
    slug = models.SlugField(max_length=80, unique=True)
    niche = models.CharField(max_length=20, choices=Niche.choices, default=Niche.BARBERSHOP)
    is_active = models.BooleanField(default=True)
    settings = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name
