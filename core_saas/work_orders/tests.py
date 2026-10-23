from decimal import Decimal

import pytest

from audit.models import AuditLog
from crm.models import Address, Customer
from permissions.roles import Role
from scheduling.models import Professional
from work_orders.models import WorkOrder

pytestmark = pytest.mark.django_db

URL = "/api/v1/work-orders/"


@pytest.fixture
def customer(tenant):
    return Customer.objects.create(tenant=tenant, full_name="Ana")


@pytest.fixture
def technician(tenant):
    return Professional.objects.create(tenant=tenant, name="Carlos")


@pytest.fixture
def staff(tenant, make_member):
    return make_member(tenant, role=Role.STAFF)


@pytest.fixture
def client(staff, tenant, api_for):
    return api_for(staff.user, tenant)


@pytest.fixture
def work_order(client, customer, technician):
    payload = {
        "customer": str(customer.id),
        "assigned_to": str(technician.id),
        "items": [{"description": "Pintura", "quantity": "1.5", "unit_price": "100"}],
    }
    response = client.post(URL, payload, format="json")
    assert response.status_code == 201, response.json()
    return response.json()


def action(client, work_order, name, **data):
    return client.post(f"{URL}{work_order['id']}/{name}/", data, format="json")


def test_create_directly(work_order, technician, staff):
    assert work_order["number"] == 1
    assert work_order["quote"] is None
    assert work_order["assigned_to"] == str(technician.id)
    assert work_order["total"] == "150.00"
    assert work_order["history"] == [
        {
            "from_status": "",
            "to_status": "open",
            "note": "",
            "actor": staff.user.email,
            "created_at": work_order["history"][0]["created_at"],
        }
    ]


def test_status_flow_records_history_and_timestamps(client, work_order):
    started = action(client, work_order, "start").json()
    assert started["status"] == "in_progress" and started["started_at"]

    held = action(client, work_order, "hold", note="Aguardando peça").json()
    resumed = action(client, work_order, "start").json()
    assert resumed["started_at"] == started["started_at"]  # first start is kept

    completed = action(client, work_order, "complete").json()
    assert completed["completed_at"]
    assert [(h["from_status"], h["to_status"]) for h in completed["history"]] == [
        ("", "open"),
        ("open", "in_progress"),
        ("in_progress", "on_hold"),
        ("on_hold", "in_progress"),
        ("in_progress", "completed"),
    ]
    assert held["history"][-1]["note"] == "Aguardando peça"
    assert AuditLog.objects.filter(action="work_orders.work_order_completed").exists()


def test_closed_work_order_is_frozen(client, work_order):
    action(client, work_order, "cancel", note="Cliente desistiu")
    assert action(client, work_order, "start").status_code == 400
    assert action(client, work_order, "complete").status_code == 400
    assert client.patch(f"{URL}{work_order['id']}/", {"notes": "x"}, format="json").status_code == 400


def test_on_hold_cannot_complete_directly(client, work_order):
    action(client, work_order, "hold")
    assert action(client, work_order, "complete").status_code == 400


def test_update_items_recomputes_total(client, work_order):
    response = client.patch(
        f"{URL}{work_order['id']}/",
        {"items": [{"description": "Peça", "quantity": "2", "unit_price": "12.34"}], "discount": "4.68"},
        format="json",
    )
    assert response.status_code == 200
    assert (response.json()["subtotal"], response.json()["total"]) == ("24.68", "20.00")


def test_cannot_assign_professional_from_another_tenant(client, customer, other_tenant):
    foreign = Professional.objects.create(tenant=other_tenant, name="Intruso")
    response = client.post(URL, {"customer": str(customer.id), "assigned_to": str(foreign.id)}, format="json")
    assert response.status_code == 400
    assert "assigned_to" in response.json()


def test_list_is_scoped_and_filterable(client, work_order, other_tenant):
    other_customer = Customer.objects.create(tenant=other_tenant, full_name="Beto")
    WorkOrder.objects.create(tenant=other_tenant, customer=other_customer, number=1, total=Decimal(0))
    assert client.get(URL).json()["count"] == 1
    assert client.get(URL, {"status": "completed"}).json()["count"] == 0
    assert client.get(URL, {"assigned_to": "nope"}).status_code == 400


def test_work_orders_cannot_be_deleted(client, work_order):
    assert client.delete(f"{URL}{work_order['id']}/").status_code == 405


def test_work_order_address_follows_customer(client, customer, tenant, work_order):
    assert work_order["address"] is None
    home = Address.objects.create(tenant=tenant, customer=customer, street="Rua A", city="São Paulo", state="SP")
    response = client.patch(f"{URL}{work_order['id']}/", {"address": str(home.id)}, format="json")
    assert response.json()["address_summary"] == "Rua A, s/n, São Paulo/SP"

    other = Customer.objects.create(tenant=tenant, full_name="Bia")
    theirs = Address.objects.create(tenant=tenant, customer=other, street="Rua B", city="São Paulo", state="SP")
    response = client.patch(f"{URL}{work_order['id']}/", {"address": str(theirs.id)}, format="json")
    assert response.status_code == 400
    assert "address" in response.json()

    # Trocar de cliente leva o endereço principal do novo cliente (aqui nenhum, pois `theirs` não é principal).
    response = client.patch(f"{URL}{work_order['id']}/", {"customer": str(other.id)}, format="json")
    assert response.json()["address"] is None
