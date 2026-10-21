"""Confirmação de horários: link público, pedidos automáticos e respostas do cliente."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from audit.models import AuditLog
from common.dates import start_of_day
from crm.models import CommunicationConsent, Customer
from permissions.roles import Role
from scheduling import confirmations
from scheduling.models import Appointment, AppointmentStatus, Professional, Service

pytestmark = pytest.mark.django_db

TOKEN = "token-de-teste"


@pytest.fixture
def make_appointment(tenant):
    """Cria visitas direto no banco (a regra de expediente é testada em tests.py)."""
    customer = Customer.objects.create(tenant=tenant, full_name="Ana Souza", phone="5511987654321")
    professional = Professional.objects.create(tenant=tenant, name="Carlos")
    service = Service.objects.create(
        tenant=tenant, name="Limpeza de split", duration_minutes=30, price=Decimal("50.00")
    )

    def make(in_hours, status=AppointmentStatus.SCHEDULED, **extra):
        starts_at = timezone.now() + timedelta(hours=in_hours)
        return Appointment.objects.create(
            tenant=tenant,
            customer=customer,
            professional=professional,
            service=service,
            starts_at=starts_at,
            ends_at=starts_at + timedelta(minutes=30),
            price=Decimal("50.00"),
            status=status,
            **extra,
        )

    return make


def public(token, action=""):
    return f"/api/v1/public/appointments/{token}/{action + '/' if action else ''}"


def test_link_shows_the_appointment_and_confirms_it(make_appointment, tenant):
    appointment = make_appointment(in_hours=20)
    token = confirmations.confirmation_token(appointment)
    client = APIClient()

    shown = client.get(public(token)).json()
    assert shown["business_name"] == tenant.name and shown["customer_first_name"] == "Ana"
    assert shown["can_respond"] is True and "phone" not in shown and "price" not in shown

    assert client.post(public(token, "confirm")).json()["status"] == "confirmed"
    assert client.post(public(token, "confirm")).status_code == 200  # confirmar de novo não é erro
    log = AuditLog.objects.get(action="scheduling.appointment_confirmed")
    assert log.changes["via"] == "link" and log.actor is None and log.tenant == tenant


def test_link_cancels_and_then_stops_accepting_answers(make_appointment):
    token = confirmations.confirmation_token(make_appointment(in_hours=20))
    client = APIClient()
    assert client.post(public(token, "cancel")).json()["status"] == "cancelled"
    assert client.get(public(token)).json()["can_respond"] is False
    assert client.post(public(token, "confirm")).status_code == 400


def test_bad_or_started_links_are_refused(make_appointment):
    assert APIClient().get(public("nao-e-um-token")).status_code == 404
    started = make_appointment(in_hours=-1)
    assert APIClient().post(public(confirmations.confirmation_token(started), "confirm")).status_code == 400


def test_only_appointments_in_the_window_are_claimed_once(make_appointment):
    too_soon = make_appointment(in_hours=1)
    due = make_appointment(in_hours=5)
    later = make_appointment(in_hours=30)
    confirmed = make_appointment(in_hours=6, status=AppointmentStatus.CONFIRMED)

    assert [a.pk for a in confirmations.claim_due_confirmations()] == [due.pk]
    assert confirmations.claim_due_confirmations() == []
    due.refresh_from_db()
    assert due.confirmation_requested_at is not None
    for untouched in (too_soon, later, confirmed):
        untouched.refresh_from_db()
        assert untouched.confirmation_requested_at is None


@override_settings(INTERNAL_SERVICE_TOKEN=TOKEN)
def test_internal_api_hands_out_due_confirmations_and_takes_answers(make_appointment, tenant, other_tenant):
    appointment = make_appointment(in_hours=5)
    CommunicationConsent.objects.create(tenant=tenant, customer=appointment.customer, channel="whatsapp", granted=True)
    service = APIClient()
    assert service.post("/internal/v1/confirmations/due/").status_code == 403  # sem token de serviço
    service.credentials(HTTP_AUTHORIZATION=f"Bearer {TOKEN}")

    items = service.post("/internal/v1/confirmations/due/").json()["items"]
    assert len(items) == 1
    item = items[0]
    assert item["appointment_id"] == str(appointment.pk) and item["consents"] == {"whatsapp": True}
    assert item["confirmation_url"].startswith("http://localhost:5173/confirmar/")

    answer = {"tenant_id": str(tenant.id), "appointment_id": str(appointment.pk), "channel": "whatsapp"}
    wrong_tenant = {**answer, "tenant_id": str(other_tenant.id), "response": "confirm"}
    assert service.post("/internal/v1/confirmations/respond/", wrong_tenant, format="json").status_code == 404
    response = service.post("/internal/v1/confirmations/respond/", {**answer, "response": "cancel"}, format="json")
    assert response.json() == {"status": "cancelled"}
    again = service.post("/internal/v1/confirmations/respond/", {**answer, "response": "confirm"}, format="json")
    assert again.status_code == 409


def test_front_desk_lists_tomorrows_open_appointments_with_links(make_appointment, tenant, make_member, api_for):
    client = api_for(make_member(tenant, role=Role.STAFF).user, tenant)
    tomorrow = (timezone.now().astimezone(tenant.tzinfo) + timedelta(days=1)).date()
    open_one = make_appointment(in_hours=0)
    open_one.starts_at = start_of_day(tomorrow, tenant.tzinfo) + timedelta(hours=10)
    open_one.ends_at = open_one.starts_at + timedelta(minutes=30)
    open_one.save()

    body = client.get("/api/v1/scheduling/appointments/confirmations/").json()
    assert body["date"] == tomorrow.isoformat()
    assert [row["id"] for row in body["results"]] == [str(open_one.pk)]
    assert body["results"][0]["confirmation_url"].endswith(confirmations.confirmation_token(open_one))
