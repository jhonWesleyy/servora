import re

from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q

from common.models import TenantScopedModel


def normalize_phone(value):
    """Guarda telefones só com dígitos e código do país, para o Messaging casar números do WhatsApp.

    Números brasileiros digitados sem código do país (10 ou 11 dígitos) ganham `55`.
    """
    digits = re.sub(r"\D", "", value or "")
    if not digits:
        return ""
    if len(digits) in (10, 11):
        digits = f"55{digits}"
    if not 12 <= len(digits) <= 15:
        raise ValidationError("Telefone inválido.")
    return digits


class Tag(TenantScopedModel):
    name = models.CharField(max_length=50)
    color = models.CharField(max_length=7, blank=True, help_text="Hex, ex.: #1E88E5")

    class Meta:
        ordering = ["name"]
        constraints = [models.UniqueConstraint(fields=["tenant", "name"], name="unique_tag_name_per_tenant")]

    def __str__(self):
        return self.name


class CustomerStatus(models.TextChoices):
    LEAD = "lead", "Lead"
    ACTIVE = "active", "Cliente"
    INACTIVE = "inactive", "Inativo"


class CustomerSource(models.TextChoices):
    MANUAL = "manual", "Cadastro manual"
    WALK_IN = "walk_in", "Balcão"
    PHONE = "phone", "Telefone"
    WHATSAPP = "whatsapp", "WhatsApp"
    # Busca no Google ou perfil da empresa no Google: de onde vem boa parte dos chamados técnicos.
    GOOGLE = "google", "Google"
    INSTAGRAM = "instagram", "Instagram"
    REFERRAL = "referral", "Indicação"
    OTHER = "other", "Outro"


class Customer(TenantScopedModel):
    """Lead ou cliente da empresa. Leads são clientes com situação `lead`."""

    full_name = models.CharField(max_length=150)
    phone = models.CharField(max_length=15, blank=True)
    email = models.EmailField(blank=True)
    birth_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=CustomerStatus.choices, default=CustomerStatus.ACTIVE)
    source = models.CharField(max_length=10, choices=CustomerSource.choices, default=CustomerSource.MANUAL)
    notes = models.TextField(blank=True)
    tags = models.ManyToManyField(Tag, blank=True, related_name="customers")

    class Meta:
        ordering = ["full_name"]
        constraints = [
            models.UniqueConstraint(
                fields=["tenant", "phone"], condition=~Q(phone=""), name="unique_customer_phone_per_tenant"
            ),
        ]

    def __str__(self):
        return self.full_name


class State(models.TextChoices):
    AC = "AC", "Acre"
    AL = "AL", "Alagoas"
    AP = "AP", "Amapá"
    AM = "AM", "Amazonas"
    BA = "BA", "Bahia"
    CE = "CE", "Ceará"
    DF = "DF", "Distrito Federal"
    ES = "ES", "Espírito Santo"
    GO = "GO", "Goiás"
    MA = "MA", "Maranhão"
    MT = "MT", "Mato Grosso"
    MS = "MS", "Mato Grosso do Sul"
    MG = "MG", "Minas Gerais"
    PA = "PA", "Pará"
    PB = "PB", "Paraíba"
    PR = "PR", "Paraná"
    PE = "PE", "Pernambuco"
    PI = "PI", "Piauí"
    RJ = "RJ", "Rio de Janeiro"
    RN = "RN", "Rio Grande do Norte"
    RS = "RS", "Rio Grande do Sul"
    RO = "RO", "Rondônia"
    RR = "RR", "Roraima"
    SC = "SC", "Santa Catarina"
    SP = "SP", "São Paulo"
    SE = "SE", "Sergipe"
    TO = "TO", "Tocantins"


class Address(TenantScopedModel):
    """Local de atendimento do cliente (casa, loja, condomínio...).

    Visitas, orçamentos e OS apontam para um endereço, por isso ele nunca é apagado pela
    API: desative em vez disso. Cada cliente tem no máximo um endereço principal, sempre
    ativo, usado como padrão nos agendamentos e documentos (`crm.addresses`).
    """

    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="addresses")
    label = models.CharField(max_length=50, blank=True, help_text="Ex.: Casa, Loja, Escritório.")
    postal_code = models.CharField(max_length=8, blank=True, help_text="CEP, só dígitos.")
    street = models.CharField(max_length=150)
    number = models.CharField(max_length=20, blank=True)
    complement = models.CharField(max_length=80, blank=True)
    neighborhood = models.CharField(max_length=80, blank=True)
    city = models.CharField(max_length=80)
    state = models.CharField(max_length=2, choices=State.choices)
    # O que o técnico precisa para chegar e entrar: ponto de referência, portaria, vaga.
    reference = models.CharField(max_length=200, blank=True)
    is_primary = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["-is_primary", "created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["customer"], condition=Q(is_primary=True), name="one_primary_address_per_customer"
            ),
            models.CheckConstraint(condition=~Q(is_primary=True, is_active=False), name="primary_address_is_active"),
        ]

    def __str__(self):
        return self.summary

    @property
    def summary(self):
        """Endereço numa linha, no formato dos Correios: "Rua X, 12 - apto 3 - Bairro, Cidade/UF"."""
        street = ", ".join(part for part in (self.street, self.number or "s/n") if part)
        parts = [street, self.complement, self.neighborhood]
        return " - ".join(part for part in parts if part) + f", {self.city}/{self.state}"


class Channel(models.TextChoices):
    WHATSAPP = "whatsapp", "WhatsApp"
    INSTAGRAM = "instagram", "Instagram"
    EMAIL = "email", "E-mail"
    SMS = "sms", "SMS"


class CommunicationConsent(TenantScopedModel):
    """Consentimento atual (LGPD) de um cliente para um canal.

    Sem registro significa sem consentimento. O histórico de mudanças fica no
    registro de auditoria (`crm.consent_changed`).
    """

    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="consents")
    channel = models.CharField(max_length=10, choices=Channel.choices)
    granted = models.BooleanField()
    source = models.CharField(max_length=100, blank=True, help_text="Onde/como o consentimento foi obtido.")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["customer", "channel"], name="unique_consent_per_channel"),
        ]

    def __str__(self):
        return f"{self.customer} / {self.channel}: {'sim' if self.granted else 'não'}"
