from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from django.db import IntegrityError, transaction
from django.utils import timezone

from audit.models import AuditLog
from crm.models import Address, Customer
from permissions.roles import Role
from scheduling.models import Appointment, AppointmentStatus, Professional, Service, TimeOff, WorkingHours
from work_orders.models import WorkOrder, WorkOrderStatus

pytestmark = pytest.mark.django_db

APPOINTMENTS = "/api/v1/scheduling/appointments/"


@pytest.fixture
def monday():
    today = timezone.localdate()
    return today + timedelta(days=(7 - today.weekday()) or 7)


@pytest.fixture
def at(tenant, monday):
    """Aware datetime on the test Monday, in the tenant's timezone."""

    def make(hour, minute=0, day=None):
        return datetime.combine(day or monday, time(hour, minute), tzinfo=tenant.tzinfo)

    return make


@pytest.fixture
def cleaning(tenant):
    return Service.objects.create(tenant=tenant, name="Limpeza de split", duration_minutes=30, price=Decimal("50.00"))


@pytest.fixture
def technician(tenant, cleaning):
    professional = Professional.objects.create(tenant=tenant, name="Carlos")
    professional.services.add(cleaning)
    for start, end in [(time(9), time(12)), (time(13), time(18))]:
        WorkingHours.objects.create(tenant=tenant, professional=professional, weekday=0, start_time=start, end_time=end)
    return professional


@pytest.fixture
def customer(tenant):
    return Customer.objects.create(tenant=tenant, full_name="Ana")


@pytest.fixture
def client(tenant, make_member, api_for):
    return api_for(make_member(tenant, role=Role.STAFF).user, tenant)


@pytest.fixture
def book(client, customer, technician, cleaning):
    def make(starts_at, **overrides):
        payload = {
            "customer": str(customer.id),
            "professional": str(technician.id),
            "service": str(cleaning.id),
            "starts_at": starts_at.isoformat(),
            **overrides,
        }
        return client.post(APPOINTMENTS, payload, format="json")

    return make


def test_book_appointment(book, at):
    response = book(at(10))
    assert response.status_code == 201, response.json()
    body = response.json()
    assert body["status"] == "scheduled"
    assert body["price"] == "50.00"
    assert (body["customer_name"], body["professional_name"], body["service_name"]) == (
        "Ana",
        "Carlos",
        "Limpeza de split",
    )
    assert body["customer_phone"] == ""
    assert datetime.fromisoformat(body["ends_at"]) == at(10, 30)


def test_overlapping_booking_is_rejected(book, at):
    assert book(at(10)).status_code == 201
    response = book(at(10, 15))
    assert response.status_code == 400
    assert "starts_at" in response.json()


def test_database_blocks_double_booking(tenant, customer, technician, cleaning, at):
    fields = dict(tenant=tenant, customer=customer, professional=technician, service=cleaning, price=cleaning.price)
    Appointment.objects.create(starts_at=at(10), ends_at=at(10, 30), **fields)
    with pytest.raises(IntegrityError), transaction.atomic():
        Appointment.objects.create(starts_at=at(10, 15), ends_at=at(10, 45), **fields)
    # Released statuses don't hold the slot.
    Appointment.objects.create(starts_at=at(10, 15), ends_at=at(10, 45), status=AppointmentStatus.CANCELLED, **fields)


def test_cancelled_appointment_frees_the_slot(book, client, at):
    appointment = book(at(10)).json()
    response = client.post(f"{APPOINTMENTS}{appointment['id']}/cancel/", {"reason": "Imprevisto"}, format="json")
    assert response.status_code == 200
    assert response.json()["cancellation_reason"] == "Imprevisto"
    assert book(at(10)).status_code == 201


@pytest.mark.parametrize("hour, minute", [(8, 30), (12, 0), (11, 45), (17, 45)])
def test_outside_working_hours_is_rejected(book, at, hour, minute):
    response = book(at(hour, minute))
    assert response.status_code == 400
    assert "starts_at" in response.json()


def test_time_off_blocks_booking(book, tenant, technician, at):
    TimeOff.objects.create(tenant=tenant, professional=technician, starts_at=at(14), ends_at=at(16))
    assert book(at(15)).status_code == 400


def test_professional_must_offer_service(book, tenant):
    diagnosis = Service.objects.create(tenant=tenant, name="Diagnóstico", duration_minutes=20, price=Decimal("30.00"))
    response = book(timezone.now(), service=str(diagnosis.id))
    assert response.status_code == 400
    assert "service" in response.json()


def test_cannot_book_customer_from_another_tenant(book, other_tenant, at):
    foreign = Customer.objects.create(tenant=other_tenant, full_name="Intruso")
    response = book(at(10), customer=str(foreign.id))
    assert response.status_code == 400
    assert "customer" in response.json()


def test_confirm_is_audited_and_terminal_statuses_are_final(book, client, at):
    appointment_id = book(at(10)).json()["id"]

    response = client.post(f"{APPOINTMENTS}{appointment_id}/confirm/")
    assert response.status_code == 200
    assert response.json()["confirmed_at"] is not None
    assert AuditLog.objects.filter(action="scheduling.appointment_confirmed", target_id=appointment_id).exists()

    assert client.post(f"{APPOINTMENTS}{appointment_id}/complete/").status_code == 200
    assert client.post(f"{APPOINTMENTS}{appointment_id}/cancel/").status_code == 400
    assert client.patch(f"{APPOINTMENTS}{appointment_id}/", {"notes": "x"}, format="json").status_code == 400


def test_reschedule_rechecks_the_slot(book, client, at):
    first = book(at(10)).json()
    book(at(11))

    url = f"{APPOINTMENTS}{first['id']}/"
    assert client.patch(url, {"starts_at": at(11).isoformat()}, format="json").status_code == 400
    response = client.patch(url, {"starts_at": at(10, 15).isoformat()}, format="json")  # overlaps only itself
    assert response.status_code == 200
    assert datetime.fromisoformat(response.json()["ends_at"]) == at(10, 45)


def test_list_filters_by_local_date(book, client, at, monday):
    book(at(10))
    book(at(10, day=monday + timedelta(days=7)))

    day = monday.isoformat()
    results = client.get(APPOINTMENTS, {"date_from": day, "date_to": day}).json()["results"]
    assert len(results) == 1
    assert client.get(APPOINTMENTS, {"date_from": "22/09/2026"}).status_code == 400


def test_availability(book, client, cleaning, monday, at):
    url = "/api/v1/scheduling/availability/"
    params = {"service": str(cleaning.id), "date": monday.isoformat()}

    slots = client.get(url, params).json()["slots"]
    # 09:00-12:00 and 13:00-18:00, 30 min service, 15 min steps: 11 + 19 start times.
    assert len(slots) == 30
    assert datetime.fromisoformat(slots[0]["starts_at"]) == at(9)
    assert datetime.fromisoformat(slots[-1]["starts_at"]) == at(17, 30)

    book(at(10))
    starts = {datetime.fromisoformat(s["starts_at"]) for s in client.get(url, params).json()["slots"]}
    assert len(starts) == 27
    assert not starts & {at(9, 45), at(10), at(10, 15)}

    assert client.get(url, {"date": monday.isoformat()}).status_code == 400


def test_staff_cannot_configure_catalog(client, tenant, make_member, api_for):
    payload = {"name": "Diagnóstico", "duration_minutes": 20, "price": "30.00"}
    assert client.post("/api/v1/scheduling/services/", payload, format="json").status_code == 403

    admin = api_for(make_member(tenant, role=Role.ADMIN).user, tenant)
    assert admin.post("/api/v1/scheduling/services/", payload, format="json").status_code == 201


def test_working_hours_cannot_overlap(tenant, technician, make_member, api_for):
    admin = api_for(make_member(tenant, role=Role.ADMIN).user, tenant)
    url = "/api/v1/scheduling/working-hours/"
    payload = {"professional": str(technician.id), "weekday": 0, "start_time": "11:00", "end_time": "14:00"}
    assert admin.post(url, payload, format="json").status_code == 400
    payload |= {"weekday": 1}
    assert admin.post(url, payload, format="json").status_code == 201


def test_professional_membership_must_belong_to_tenant(other_tenant, tenant, make_member, api_for):
    admin = api_for(make_member(tenant, role=Role.ADMIN).user, tenant)
    foreign_member = make_member(other_tenant)
    response = admin.post(
        "/api/v1/scheduling/professionals/", {"name": "X", "membership": str(foreign_member.id)}, format="json"
    )
    assert response.status_code == 400
    assert "membership" in response.json()


def test_list_accepts_page_size_up_to_limit(book, client, at):
    for hour in (9, 10, 11):
        book(at(hour))
    assert len(client.get(APPOINTMENTS, {"page_size": 2}).json()["results"]) == 2
    assert len(client.get(APPOINTMENTS, {"page_size": 9999}).json()["results"]) == 3


def test_time_off_filter_keeps_blocks_overlapping_the_day(client, tenant, technician, at, monday):
    url = "/api/v1/scheduling/time-off/"
    overnight = TimeOff.objects.create(  # Sunday 22:00 -> Monday 10:00
        tenant=tenant, professional=technician, starts_at=at(22, day=monday - timedelta(days=1)), ends_at=at(10)
    )
    same_day = TimeOff.objects.create(tenant=tenant, professional=technician, starts_at=at(14), ends_at=at(15))
    TimeOff.objects.create(  # Tuesday only
        tenant=tenant,
        professional=technician,
        starts_at=at(9, day=monday + timedelta(days=1)),
        ends_at=at(10, day=monday + timedelta(days=1)),
    )

    day = monday.isoformat()
    ids = {block["id"] for block in client.get(url, {"date_from": day, "date_to": day}).json()["results"]}
    assert ids == {str(overnight.id), str(same_day.id)}
    assert client.get(url, {"date_from": "ontem"}).status_code == 400


def test_week_is_replaced_atomically_and_validated(tenant, technician, make_member, api_for):
    admin = api_for(make_member(tenant, role=Role.ADMIN).user, tenant)
    url = f"/api/v1/scheduling/professionals/{technician.id}/working-hours/"
    week = {
        "intervals": [
            {"weekday": 0, "start_time": "08:00", "end_time": "12:00"},
            {"weekday": 0, "start_time": "13:00", "end_time": "18:00"},
            {"weekday": 5, "start_time": "09:00", "end_time": "13:00"},
        ]
    }
    response = admin.put(url, week, format="json")
    assert response.status_code == 200
    assert [(r["weekday"], r["start_time"]) for r in response.json()] == [
        (0, "08:00:00"),
        (0, "13:00:00"),
        (5, "09:00:00"),
    ]
    assert WorkingHours.objects.filter(professional=technician).count() == 3
    assert AuditLog.objects.filter(action="scheduling.working_hours_replaced").exists()

    overlapping = {"intervals": [week["intervals"][0], {"weekday": 0, "start_time": "11:00", "end_time": "14:00"}]}
    assert admin.put(url, overlapping, format="json").status_code == 400
    assert WorkingHours.objects.filter(professional=technician).count() == 3  # untouched

    backwards = {"intervals": [{"weekday": 1, "start_time": "12:00", "end_time": "09:00"}]}
    assert admin.put(url, backwards, format="json").status_code == 400


def test_staff_cannot_replace_week(tenant, technician, client):
    url = f"/api/v1/scheduling/professionals/{technician.id}/working-hours/"
    assert client.get(url).status_code == 200
    assert client.put(url, {"intervals": []}, format="json").status_code == 403


def test_availability_can_ignore_the_appointment_being_moved(book, client, cleaning, monday, at):
    appointment = book(at(10)).json()
    url = "/api/v1/scheduling/availability/"
    params = {"service": str(cleaning.id), "date": monday.isoformat()}

    taken = {s["starts_at"] for s in client.get(url, params).json()["slots"]}
    assert at(10, 15).isoformat() not in {datetime.fromisoformat(s).isoformat() for s in taken}

    freed = {
        datetime.fromisoformat(s["starts_at"])
        for s in client.get(url, params | {"exclude": appointment["id"]}).json()["slots"]
    }
    assert at(10, 15) in freed
    # ...and the move itself is accepted.
    response = client.patch(f"{APPOINTMENTS}{appointment['id']}/", {"starts_at": at(10, 15).isoformat()}, format="json")
    assert response.status_code == 200


def test_next_free_slot(book, client, tenant, other_tenant, technician, cleaning, monday, at):
    url = "/api/v1/scheduling/availability/next/"
    params = {"service": str(cleaning.id), "from": monday.isoformat()}

    def next_start():
        slot = client.get(url, params).json()["slot"]
        return slot and datetime.fromisoformat(slot["starts_at"])

    assert next_start() == at(9)
    book(at(9))
    assert next_start() == at(9, 30)

    # The whole Monday blocked: the technician only works Mondays, so the answer is a week later.
    TimeOff.objects.create(tenant=tenant, professional=technician, starts_at=at(0), ends_at=at(23, 59))
    assert next_start() == at(9, day=monday + timedelta(days=7))

    technician.services.clear()
    assert client.get(url, params).json()["slot"] is None

    foreign = Service.objects.create(
        tenant=other_tenant, name="Limpeza de split", duration_minutes=30, price=Decimal("50.00")
    )
    assert client.get(url, {"service": str(foreign.id)}).status_code == 400


# --- Endereço e OS da visita ---------------------------------------------------


def make_address(customer, **fields):
    return Address.objects.create(
        tenant=customer.tenant,
        customer=customer,
        street=fields.pop("street", "Rua Augusta"),
        city="São Paulo",
        state="SP",
        **fields,
    )


def make_work_order(customer, **fields):
    return WorkOrder.objects.create(
        tenant=customer.tenant, customer=customer, number=WorkOrder.objects.count() + 1, **fields
    )


def test_booking_uses_customers_primary_address(book, at, customer):
    make_address(customer, street="Rua Velha")
    primary = make_address(customer, is_primary=True)
    body = book(at(10)).json()
    assert body["address"] == str(primary.id)
    assert body["address_summary"] == "Rua Augusta, s/n, São Paulo/SP"


def test_booking_without_any_address_is_allowed(book, at):
    body = book(at(10)).json()
    assert (body["address"], body["address_summary"]) == (None, None)


def test_booking_rejects_address_of_another_customer_or_inactive(book, at, tenant, other_tenant):
    other = Customer.objects.create(tenant=tenant, full_name="Bia")
    foreign = Customer.objects.create(tenant=other_tenant, full_name="Beto")
    for address in (make_address(other), make_address(foreign)):
        response = book(at(10), address=str(address.id))
        assert response.status_code == 400
        assert "address" in response.json()


def test_booking_rejects_inactive_address(book, at, customer):
    old = make_address(customer, is_active=False)
    response = book(at(10), address=str(old.id))
    assert response.status_code == 400
    assert "address" in response.json()


def test_visit_linked_to_work_order_uses_its_address(book, at, client, customer):
    make_address(customer, is_primary=True)
    site = make_address(customer, street="Av. Paulista", number="900")
    order = make_work_order(customer, address=site)

    body = book(at(10), work_order=str(order.id)).json()
    assert body["work_order"] == str(order.id)
    assert body["work_order_number"] == order.number
    assert body["address"] == str(site.id)

    listed = client.get(APPOINTMENTS, {"work_order": str(order.id)}).json()["results"]
    assert [a["id"] for a in listed] == [body["id"]]


def test_visit_rejects_work_order_of_another_customer_or_tenant(book, at, tenant, other_tenant):
    other = Customer.objects.create(tenant=tenant, full_name="Bia")
    foreign = Customer.objects.create(tenant=other_tenant, full_name="Beto")
    for order in (make_work_order(other), make_work_order(foreign)):
        response = book(at(10), work_order=str(order.id))
        assert response.status_code == 400
        assert "work_order" in response.json()


def test_closed_work_order_takes_no_new_visits(book, at, client, customer):
    order = make_work_order(customer, status=WorkOrderStatus.COMPLETED)
    response = book(at(10), work_order=str(order.id))
    assert response.status_code == 400
    assert "work_order" in response.json()

    # Uma visita que já era da OS continua editável depois que ela fecha.
    open_order = make_work_order(customer)
    visit = book(at(11), work_order=str(open_order.id)).json()
    WorkOrder.objects.filter(pk=open_order.pk).update(status=WorkOrderStatus.COMPLETED)
    response = client.patch(
        f"{APPOINTMENTS}{visit['id']}/", {"notes": "Levar escada", "work_order": str(open_order.id)}, format="json"
    )
    assert response.status_code == 200, response.json()


def test_changing_customer_resets_address(book, at, client, tenant, customer):
    make_address(customer, is_primary=True)
    other = Customer.objects.create(tenant=tenant, full_name="Bia")
    theirs = make_address(other, street="Rua da Bia", is_primary=True)
    visit = book(at(10)).json()

    response = client.patch(f"{APPOINTMENTS}{visit['id']}/", {"customer": str(other.id)}, format="json")
    assert response.status_code == 200, response.json()
    assert response.json()["address"] == str(theirs.id)


# --- Andamento em campo (tela "Hoje") ------------------------------------------


def test_en_route_then_start_records_progress(book, at, client):
    visit = book(at(10)).json()
    body = client.post(f"{APPOINTMENTS}{visit['id']}/en-route/").json()
    assert body["en_route_at"] is not None and body["started_at"] is None
    assert body["status"] == "scheduled"

    body = client.post(f"{APPOINTMENTS}{visit['id']}/start/").json()
    assert body["started_at"] is not None
    assert AuditLog.objects.filter(action="scheduling.appointment_started").count() == 1

    for action in ("start", "en-route", "no-show"):
        response = client.post(f"{APPOINTMENTS}{visit['id']}/{action}/")
        assert response.status_code == 400, action
    assert client.post(f"{APPOINTMENTS}{visit['id']}/complete/").json()["status"] == "completed"


def test_closed_visit_cannot_start(book, at, client):
    visit = book(at(10)).json()
    client.post(f"{APPOINTMENTS}{visit['id']}/cancel/")
    assert client.post(f"{APPOINTMENTS}{visit['id']}/start/").status_code == 400
    assert client.post(f"{APPOINTMENTS}{visit['id']}/en-route/").status_code == 400


def test_starting_a_visit_puts_its_work_order_in_progress(book, at, client, customer):
    order = make_work_order(customer, status=WorkOrderStatus.ON_HOLD)
    visit = book(at(10), work_order=str(order.id)).json()
    client.post(f"{APPOINTMENTS}{visit['id']}/start/")

    order.refresh_from_db()
    assert order.status == WorkOrderStatus.IN_PROGRESS
    assert order.history.get().note == "Visita iniciada no local"
    assert AuditLog.objects.filter(action="work_orders.work_order_in_progress").exists()


def test_other_tenants_visit_cannot_be_started(book, at, other_tenant, make_member, api_for):
    visit = book(at(10)).json()
    intruder = api_for(make_member(other_tenant, role=Role.OWNER).user, other_tenant)
    assert intruder.post(f"{APPOINTMENTS}{visit['id']}/start/").status_code == 404
    assert intruder.post(f"{APPOINTMENTS}{visit['id']}/en-route/").status_code == 404
    assert Appointment.objects.get(pk=visit["id"]).started_at is None
