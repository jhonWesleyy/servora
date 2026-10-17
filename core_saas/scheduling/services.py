"""Booking rules for the agenda.

`check_slot` is the single source of truth for whether an appointment fits; the
database exclusion constraint on `Appointment` backs it up against races.
"""

from contextlib import contextmanager
from datetime import datetime, time, timedelta

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from scheduling.models import RELEASED_STATUSES, Appointment, TimeOff

SLOT_STEP = timedelta(minutes=15)
SLOT_TAKEN = "Horário já ocupado para este profissional."


def working_windows(professional, day, tz):
    """The professional's working intervals on `day`, as aware datetimes."""
    return [
        (datetime.combine(day, wh.start_time, tzinfo=tz), datetime.combine(day, wh.end_time, tzinfo=tz))
        for wh in professional.working_hours.filter(weekday=day.weekday())
    ]


def _overlapping(queryset, starts_at, ends_at):
    return queryset.filter(starts_at__lt=ends_at, ends_at__gt=starts_at)


def check_slot(*, tenant, professional, service, starts_at, exclude=None):
    """Validate that `service` can be booked with `professional` at `starts_at`. Returns `ends_at`."""
    if not professional.is_active:
        raise ValidationError({"professional": "Profissional inativo."})
    if not service.is_active:
        raise ValidationError({"service": "Serviço inativo."})
    if not professional.services.filter(pk=service.pk).exists():
        raise ValidationError({"service": "Este profissional não realiza este serviço."})

    ends_at = starts_at + timedelta(minutes=service.duration_minutes)
    local_day = starts_at.astimezone(tenant.tzinfo).date()
    windows = working_windows(professional, local_day, tenant.tzinfo)
    if not any(start <= starts_at and ends_at <= end for start, end in windows):
        raise ValidationError({"starts_at": "Fora do horário de atendimento do profissional."})

    if _overlapping(TimeOff.objects.filter(professional=professional), starts_at, ends_at).exists():
        raise ValidationError({"starts_at": "Profissional indisponível neste horário."})

    appointments = Appointment.objects.filter(professional=professional).exclude(status__in=RELEASED_STATUSES)
    if exclude is not None:
        appointments = appointments.exclude(pk=exclude.pk)
    if _overlapping(appointments, starts_at, ends_at).exists():
        raise ValidationError({"starts_at": SLOT_TAKEN})
    return ends_at


@contextmanager
def booking_conflict_guard():
    """Turn a lost race on the no-overlap constraint into a validation error."""
    try:
        with transaction.atomic():
            yield
    except IntegrityError as exc:
        if "appointment_no_overlap_per_professional" in str(exc):
            raise ValidationError({"starts_at": SLOT_TAKEN}) from exc
        raise


def available_slots(*, tenant, service, day, professionals, exclude=None):
    """Free start times on `day` for `service`, per professional, in `SLOT_STEP` increments.

    `exclude` is an appointment id treated as free (the one being rescheduled).
    """
    tz = tenant.tzinfo
    duration = timedelta(minutes=service.duration_minutes)
    day_start = datetime.combine(day, time.min, tzinfo=tz)
    day_end = day_start + timedelta(days=1)
    now = timezone.now()

    slots = []
    for professional in professionals.filter(is_active=True, services=service):
        busy = [
            (a.starts_at, a.ends_at)
            for a in _overlapping(
                Appointment.objects.filter(professional=professional)
                .exclude(status__in=RELEASED_STATUSES)
                .exclude(pk=exclude),
                day_start,
                day_end,
            )
        ]
        busy += [
            (t.starts_at, t.ends_at)
            for t in _overlapping(TimeOff.objects.filter(professional=professional), day_start, day_end)
        ]
        for window_start, window_end in working_windows(professional, day, tz):
            start = window_start
            while start + duration <= window_end:
                end = start + duration
                if start >= now and not any(b_start < end and start < b_end for b_start, b_end in busy):
                    slots.append({"professional": professional.id, "starts_at": start, "ends_at": end})
                start += SLOT_STEP
    return sorted(slots, key=lambda slot: slot["starts_at"])


NEXT_SLOT_SEARCH_DAYS = 60


def next_slot(*, tenant, service, from_day, professionals, days=NEXT_SLOT_SEARCH_DAYS):
    """Earliest free slot from `from_day` on, looking at most `days` days ahead (None if none)."""
    if not professionals.filter(is_active=True, services=service).exists():
        return None
    for offset in range(days):
        if slots := available_slots(
            tenant=tenant, service=service, day=from_day + timedelta(days=offset), professionals=professionals
        ):
            return slots[0]
    return None
