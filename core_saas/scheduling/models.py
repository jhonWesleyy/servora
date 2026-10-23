from django.contrib.postgres.constraints import ExclusionConstraint
from django.contrib.postgres.fields import DateTimeRangeField, RangeOperators
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import F, Func, Q
from django.utils import timezone

from common.models import TenantScopedModel


class TsTzRange(Func):
    function = "TSTZRANGE"
    output_field = DateTimeRangeField()  # pyright: ignore[reportAssignmentType]  (Django docs pattern)


class Service(TenantScopedModel):
    name = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    duration_minutes = models.PositiveIntegerField()
    price = models.DecimalField(max_digits=10, decimal_places=2)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.CheckConstraint(condition=Q(duration_minutes__gt=0), name="service_duration_positive"),
            models.CheckConstraint(condition=Q(price__gte=0), name="service_price_not_negative"),
        ]

    def __str__(self):
        return self.name


class Professional(TenantScopedModel):
    """Quem realiza os serviços. Pode ou não ter login (`membership`)."""

    name = models.CharField(max_length=150)
    membership = models.OneToOneField(
        "identity.Membership", null=True, blank=True, on_delete=models.SET_NULL, related_name="professional"
    )
    services = models.ManyToManyField(Service, blank=True, related_name="professionals")
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class Weekday(models.IntegerChoices):
    MONDAY = 0, "Segunda"
    TUESDAY = 1, "Terça"
    WEDNESDAY = 2, "Quarta"
    THURSDAY = 3, "Quinta"
    FRIDAY = 4, "Sexta"
    SATURDAY = 5, "Sábado"
    SUNDAY = 6, "Domingo"


class WorkingHours(TenantScopedModel):
    """Janela semanal de atendimento, no fuso da empresa. Pode haver várias por dia (ex.: pausa para almoço)."""

    professional = models.ForeignKey(Professional, on_delete=models.CASCADE, related_name="working_hours")
    weekday = models.PositiveSmallIntegerField(choices=Weekday.choices)
    start_time = models.TimeField()
    end_time = models.TimeField()

    class Meta:
        ordering = ["weekday", "start_time"]
        constraints = [
            models.CheckConstraint(condition=Q(start_time__lt=F("end_time")), name="working_hours_start_before_end"),
        ]

    def __str__(self):
        return f"{self.professional} {Weekday(self.weekday).label} {self.start_time:%H:%M}-{self.end_time:%H:%M}"


class TimeOff(TenantScopedModel):
    """Período em que o profissional não atende (férias, consulta, compromisso)."""

    professional = models.ForeignKey(Professional, on_delete=models.CASCADE, related_name="time_off")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    reason = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["starts_at"]
        constraints = [
            models.CheckConstraint(condition=Q(starts_at__lt=F("ends_at")), name="time_off_start_before_end"),
        ]

    def __str__(self):
        return f"{self.professional} {self.starts_at:%Y-%m-%d %H:%M}"


class AppointmentStatus(models.TextChoices):
    SCHEDULED = "scheduled", "Agendada"
    CONFIRMED = "confirmed", "Confirmada"
    COMPLETED = "completed", "Concluída"
    CANCELLED = "cancelled", "Cancelada"
    # O técnico foi ao local e não havia ninguém para recebê-lo.
    NO_SHOW = "no_show", "Cliente ausente"


# Situações que liberam o horário do profissional.
RELEASED_STATUSES = [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW]

ALLOWED_TRANSITIONS = {
    AppointmentStatus.SCHEDULED: {
        AppointmentStatus.CONFIRMED,
        AppointmentStatus.CANCELLED,
        AppointmentStatus.COMPLETED,
        AppointmentStatus.NO_SHOW,
    },
    AppointmentStatus.CONFIRMED: {AppointmentStatus.CANCELLED, AppointmentStatus.COMPLETED, AppointmentStatus.NO_SHOW},
}


class Appointment(TenantScopedModel):
    """Uma visita do técnico ao cliente para realizar um serviço (ADR 0008)."""

    customer = models.ForeignKey("crm.Customer", on_delete=models.PROTECT, related_name="appointments")
    professional = models.ForeignKey(Professional, on_delete=models.PROTECT, related_name="appointments")
    service = models.ForeignKey(Service, on_delete=models.PROTECT, related_name="appointments")
    # Onde o técnico vai. Opcional porque visitas antigas e cadastros rápidos podem não ter.
    address = models.ForeignKey(
        "crm.Address", null=True, blank=True, on_delete=models.PROTECT, related_name="appointments"
    )
    # A OS que esta visita executa. Uma OS pode precisar de várias visitas (diagnóstico, retorno).
    work_order = models.ForeignKey(
        "work_orders.WorkOrder", null=True, blank=True, on_delete=models.PROTECT, related_name="appointments"
    )
    starts_at = models.DateTimeField()
    # Sempre starts_at + duração do serviço; definido pelo serviço de agenda, nunca pelo cliente.
    ends_at = models.DateTimeField()
    status = models.CharField(max_length=10, choices=AppointmentStatus.choices, default=AppointmentStatus.SCHEDULED)
    # Preço no momento do agendamento, para mudanças no catálogo não reescreverem o histórico.
    price = models.DecimalField(max_digits=10, decimal_places=2)
    notes = models.TextField(blank=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancellation_reason = models.CharField(max_length=200, blank=True)
    # Quando a automação de confirmação pediu a confirmação ao cliente (uma vez por horário).
    confirmation_requested_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["starts_at"]
        indexes = [models.Index(fields=["tenant", "starts_at"])]
        constraints = [
            models.CheckConstraint(condition=Q(starts_at__lt=F("ends_at")), name="appointment_start_before_end"),
            # Proteção no banco contra dois horários simultâneos do mesmo profissional (inclusive em corrida).
            ExclusionConstraint(
                name="appointment_no_overlap_per_professional",
                expressions=[
                    (TsTzRange("starts_at", "ends_at"), RangeOperators.OVERLAPS),
                    ("professional", RangeOperators.EQUAL),
                ],
                condition=~Q(status__in=RELEASED_STATUSES),
            ),
        ]

    def __str__(self):
        return f"{self.customer} com {self.professional} em {self.starts_at:%Y-%m-%d %H:%M}"

    def transition_to(self, status, reason=""):
        if status not in ALLOWED_TRANSITIONS.get(self.status, set()):
            raise ValidationError(f"Não é possível mudar de '{self.status}' para '{status}'.")
        self.status = status
        if status == AppointmentStatus.CONFIRMED:
            self.confirmed_at = timezone.now()
        elif status == AppointmentStatus.CANCELLED:
            self.cancelled_at = timezone.now()
            self.cancellation_reason = reason
