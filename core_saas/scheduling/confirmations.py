"""Confirmação de horários pelo cliente.

O cliente confirma ou cancela pelo link público (`/confirmar/<token>` no painel)
ou respondendo à mensagem de confirmação (o serviço de Mensagens repassa a
resposta pela API interna). Em todos os casos a mudança passa por aqui, que é o
único lugar que decide se o horário ainda aceita resposta.

O token do link é assinado (`django.core.signing`), sem tabela: carrega só o id
do horário e vale enquanto o horário não começou. Trocar o `SECRET_KEY`
invalida todos os links já enviados.
"""

from datetime import timedelta

from django.conf import settings
from django.core import signing
from django.core.exceptions import ValidationError
from django.utils import timezone

from audit.services import record
from scheduling.models import Appointment, AppointmentStatus

SALT = "scheduling.appointment-confirmation"
# O pedido sai para horários que começam entre 2 h e 24 h a partir de agora: com
# antecedência suficiente para responder, e nunca para algo marcado em cima da hora.
REQUEST_WINDOW = timedelta(hours=24)
MIN_LEAD_TIME = timedelta(hours=2)

OPEN_STATUSES = (AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED)


class Response:
    CONFIRM = "confirm"
    CANCEL = "cancel"


def confirmation_token(appointment):
    return signing.dumps({"a": str(appointment.pk)}, salt=SALT, compress=True)


def confirmation_url(appointment):
    return f"{settings.PUBLIC_APP_URL}/confirmar/{confirmation_token(appointment)}"


def appointment_from_token(token):
    """O horário do link, ou None se o token for inválido ou a empresa estiver inativa."""
    try:
        data = signing.loads(token, salt=SALT)
    except signing.BadSignature:
        return None
    return (
        Appointment.objects.select_related("tenant", "customer", "professional", "service")
        .filter(pk=data.get("a"), tenant__is_active=True)
        .first()
    )


def can_respond(appointment, now=None):
    """Aceita resposta enquanto o horário está em aberto e ainda não começou."""
    return appointment.status in OPEN_STATUSES and appointment.starts_at > (now or timezone.now())


def respond(appointment, response, *, via, request=None):
    """Confirma ou cancela a pedido do cliente. Idempotente para "confirmar de novo".

    `via` registra por onde veio a resposta (`link`, `whatsapp`, `generic`...).
    Lança `ValidationError` se o horário não aceita mais resposta.
    """
    appointment = Appointment.objects.select_for_update().select_related("tenant").get(pk=appointment.pk)
    if not can_respond(appointment):
        raise ValidationError("Este horário não pode mais ser confirmado ou cancelado por aqui.")
    if response == Response.CONFIRM and appointment.status == AppointmentStatus.CONFIRMED:
        return appointment

    previous = appointment.status
    if response == Response.CONFIRM:
        appointment.transition_to(AppointmentStatus.CONFIRMED)
    elif response == Response.CANCEL:
        appointment.transition_to(AppointmentStatus.CANCELLED, reason="Cancelado pelo cliente.")
    else:
        raise ValidationError({"response": "Use confirm ou cancel."})
    appointment.save()
    record(
        f"scheduling.appointment_{appointment.status}",
        tenant=appointment.tenant,
        target=appointment,
        changes={"from": previous, "to": appointment.status, "by": "customer", "via": via},
        request=request,
    )
    return appointment


def claim_due_confirmations(now=None, limit=200):
    """Horários que precisam do pedido de confirmação, já marcados como pedidos.

    `skip_locked` deixa dois workers rodarem ao mesmo tempo sem pedir duas vezes:
    cada horário é reivindicado por um só. Chamar dentro de uma transação.
    """
    now = now or timezone.now()
    due = list(
        Appointment.objects.select_for_update(skip_locked=True, of=("self",))
        .select_related("tenant", "customer", "professional", "service")
        .prefetch_related("customer__consents")
        .filter(
            status=AppointmentStatus.SCHEDULED,
            confirmation_requested_at=None,
            tenant__is_active=True,
            starts_at__gte=now + MIN_LEAD_TIME,
            starts_at__lte=now + REQUEST_WINDOW,
        )
        .order_by("starts_at")[:limit]
    )
    for appointment in due:
        appointment.confirmation_requested_at = now
    Appointment.objects.bulk_update(due, ["confirmation_requested_at"])
    for appointment in due:
        record(
            "scheduling.confirmation_requested",
            tenant=appointment.tenant,
            target=appointment,
            changes={"via": "automation"},
        )
    return due
