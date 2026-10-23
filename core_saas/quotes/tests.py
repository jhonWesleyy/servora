from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from audit.models import AuditLog
from crm.models import Address, Customer
from permissions.roles import Role
from quotes.models import Quote
from scheduling.models import Service
from work_orders.models import WorkOrder

pytestmark = pytest.mark.django_db

URL = "/api/v1/quotes/"


@pytest.fixture
def customer(tenant):
    return Customer.objects.create(tenant=tenant, full_name="Ana", status="lead")


@pytest.fixture
def cleaning(tenant):
    return Service.objects.create(tenant=tenant, name="Limpeza de split", duration_minutes=30, price=Decimal("50.00"))


@pytest.fixture
def client(tenant, make_member, api_for):
    return api_for(make_member(tenant, role=Role.STAFF).user, tenant)


@pytest.fixture
def create_quote(client, customer, cleaning):
    def make(**overrides):
        payload = {
            "customer": str(customer.id),
            "items": [
                {"service": str(cleaning.id), "quantity": "2"},
                {"description": "Filtro de ar", "quantity": "1", "unit_price": "35.90"},
            ],
            **overrides,
        }
        response = client.post(URL, payload, format="json")
        assert response.status_code == 201, response.json()
        return response.json()

    return make


def action(client, quote, name, **data):
    return client.post(f"{URL}{quote['id']}/{name}/", data, format="json")


def test_create_quote_computes_totals_and_defaults_from_service(create_quote):
    quote = create_quote(discount="5.90")
    assert quote["number"] == 1
    assert quote["status"] == "draft"
    first, second = quote["items"]
    assert (first["description"], first["unit_price"], first["total"]) == ("Limpeza de split", "50.00", "100.00")
    assert second["total"] == "35.90"
    assert (quote["subtotal"], quote["discount"], quote["total"]) == ("135.90", "5.90", "130.00")


def test_numbers_are_sequential_per_tenant(create_quote, other_tenant, make_member, api_for):
    assert [create_quote()["number"] for _ in range(3)] == [1, 2, 3]

    other_customer = Customer.objects.create(tenant=other_tenant, full_name="Beto")
    other = api_for(make_member(other_tenant, role=Role.STAFF).user, other_tenant)
    response = other.post(URL, {"customer": str(other_customer.id)}, format="json")
    assert response.json()["number"] == 1


def test_discount_cannot_exceed_subtotal(client, customer):
    payload = {
        "customer": str(customer.id),
        "discount": "10.00",
        "items": [{"description": "X", "quantity": "1", "unit_price": "5"}],
    }
    response = client.post(URL, payload, format="json")
    assert response.status_code == 400
    assert "discount" in response.json()


def test_item_without_service_needs_description_and_price(client, customer):
    response = client.post(URL, {"customer": str(customer.id), "items": [{"quantity": "1"}]}, format="json")
    assert response.status_code == 400


def test_cannot_use_other_tenants_customer_or_service(client, customer, other_tenant):
    foreign_service = Service.objects.create(tenant=other_tenant, name="X", duration_minutes=10, price=Decimal("1.00"))
    response = client.post(
        URL,
        {"customer": str(customer.id), "items": [{"service": str(foreign_service.id), "quantity": "1"}]},
        format="json",
    )
    assert response.status_code == 400

    foreign_customer = Customer.objects.create(tenant=other_tenant, full_name="Beto")
    assert client.post(URL, {"customer": str(foreign_customer.id)}, format="json").status_code == 400


def test_update_replaces_items_only_while_draft(client, create_quote):
    quote = create_quote()
    url = f"{URL}{quote['id']}/"
    response = client.patch(
        url, {"items": [{"description": "Só isso", "quantity": "1", "unit_price": "10"}]}, format="json"
    )
    assert response.status_code == 200
    assert [i["description"] for i in response.json()["items"]] == ["Só isso"]
    assert response.json()["total"] == "10.00"

    assert action(client, quote, "send").status_code == 200
    assert client.patch(url, {"notes": "x"}, format="json").status_code == 400


def test_empty_quote_cannot_be_sent(client, customer):
    quote = client.post(URL, {"customer": str(customer.id)}, format="json").json()
    assert action(client, quote, "send").status_code == 400


def test_full_flow_converts_to_work_order(client, create_quote, customer):
    quote = create_quote(discount="5.90", notes="Cliente prefere manhã")
    assert action(client, quote, "send").json()["sent_at"] is not None

    approved = action(client, quote, "approve")
    assert approved.status_code == 200
    customer.refresh_from_db()
    assert customer.status == "active"  # lead promoted

    response = action(client, quote, "convert")
    assert response.status_code == 201
    work_order = response.json()
    assert work_order["number"] == 1
    assert work_order["quote"] == quote["id"]
    assert work_order["status"] == "open"
    assert (work_order["subtotal"], work_order["discount"], work_order["total"]) == ("135.90", "5.90", "130.00")
    assert [i["description"] for i in work_order["items"]] == ["Limpeza de split", "Filtro de ar"]
    assert work_order["history"][0]["note"] == "Criada a partir do orçamento #1"

    converted = client.get(f"{URL}{quote['id']}/").json()
    assert converted["status"] == "converted"
    assert converted["work_order"] == work_order["id"]
    assert action(client, quote, "convert").status_code == 400
    assert WorkOrder.objects.count() == 1
    assert AuditLog.objects.filter(action="quotes.quote_converted").exists()


def test_expired_quote_cannot_be_approved(client, create_quote):
    yesterday = (timezone.localdate() - timedelta(days=1)).isoformat()
    quote = create_quote(valid_until=yesterday)
    sent = action(client, quote, "send").json()
    assert sent["is_expired"] is True
    assert action(client, quote, "approve").status_code == 400


def test_reject_then_revise_back_to_draft(client, create_quote):
    quote = create_quote()
    action(client, quote, "send")
    rejected = action(client, quote, "reject", reason="Achou caro").json()
    assert (rejected["status"], rejected["rejection_reason"]) == ("rejected", "Achou caro")

    revised = action(client, quote, "revise").json()
    assert (revised["status"], revised["rejection_reason"], revised["sent_at"]) == ("draft", "", None)


def test_only_drafts_can_be_deleted(client, create_quote):
    draft, sent = create_quote(), create_quote()
    action(client, sent, "send")
    assert client.delete(f"{URL}{draft['id']}/").status_code == 204
    assert client.delete(f"{URL}{sent['id']}/").status_code == 400
    assert Quote.objects.count() == 1


def test_quotes_are_scoped_to_tenant(client, create_quote, other_tenant):
    create_quote()
    other_customer = Customer.objects.create(tenant=other_tenant, full_name="Beto")
    foreign = Quote.objects.create(tenant=other_tenant, customer=other_customer, number=1)
    assert client.get(URL).json()["count"] == 1
    assert client.get(f"{URL}{foreign.id}/").status_code == 404


def test_list_shows_customer_and_searches_by_number_or_name(client, create_quote, tenant):
    first = create_quote()
    other = Customer.objects.create(tenant=tenant, full_name="Bruno Lima", phone="5511912345678")
    create_quote(customer=str(other.id))

    rows = client.get(URL).json()["results"]
    assert [(q["number"], q["customer_name"]) for q in rows] == [(2, "Bruno Lima"), (1, "Ana")]
    assert [q["number"] for q in client.get(URL, {"q": "1"}).json()["results"]] == [1]
    assert [q["number"] for q in client.get(URL, {"q": "#2"}).json()["results"]] == [2]
    assert [q["number"] for q in client.get(URL, {"q": "bruno"}).json()["results"]] == [2]
    assert [q["number"] for q in client.get(URL, {"q": "91234-5678"}).json()["results"]] == []  # not only digits
    assert [q["number"] for q in client.get(URL, {"q": "912345678"}).json()["results"]] == [2]

    action(client, first, "send")
    action(client, first, "approve")
    action(client, first, "convert")
    converted = client.get(f"{URL}{first['id']}/").json()
    assert converted["work_order_number"] == 1
    work_order = client.get(f"/api/v1/work-orders/{converted['work_order']}/").json()
    assert work_order["quote_number"] == 1 and work_order["customer_name"] == "Ana"


def test_quote_address_defaults_to_primary_and_carries_to_work_order(client, create_quote, customer, tenant):
    primary = Address.objects.create(
        tenant=tenant, customer=customer, street="Rua Augusta", city="São Paulo", state="SP", is_primary=True
    )
    site = Address.objects.create(tenant=tenant, customer=customer, street="Av. Paulista", city="São Paulo", state="SP")
    quote = create_quote()
    assert quote["address"] == str(primary.id)

    quote = client.patch(f"{URL}{quote['id']}/", {"address": str(site.id)}, format="json").json()
    assert quote["address_summary"] == "Av. Paulista, s/n, São Paulo/SP"
    action(client, quote, "send")
    action(client, quote, "approve")
    work_order = action(client, quote, "convert").json()
    assert work_order["address"] == str(site.id)


def test_quote_rejects_address_of_another_customer(create_quote, client, customer, tenant, other_tenant):
    for owner in (
        Customer.objects.create(tenant=tenant, full_name="Bia"),
        Customer.objects.create(tenant=other_tenant, full_name="Beto"),
    ):
        address = Address.objects.create(tenant=owner.tenant, customer=owner, street="Rua X", city="Santos", state="SP")
        response = client.post(URL, {"customer": str(customer.id), "address": str(address.id)}, format="json")
        assert response.status_code == 400
        assert "address" in response.json()
