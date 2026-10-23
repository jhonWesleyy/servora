import pytest

from crm.models import Address, Customer
from permissions.roles import Role

pytestmark = pytest.mark.django_db

URL = "/api/v1/crm/addresses/"


@pytest.fixture
def client(tenant, make_member, api_for):
    return api_for(make_member(tenant, role=Role.STAFF).user, tenant)


@pytest.fixture
def customer(tenant):
    return Customer.objects.create(tenant=tenant, full_name="Ana")


@pytest.fixture
def create(client, customer):
    def make(**overrides):
        payload = {
            "customer": str(customer.id),
            "street": "Rua Augusta",
            "number": "100",
            "city": "São Paulo",
            "state": "SP",
            **overrides,
        }
        response = client.post(URL, payload, format="json")
        assert response.status_code == 201, response.json()
        return response.json()

    return make


def primary_ids(customer):
    return list(Address.objects.filter(customer=customer, is_primary=True).values_list("id", flat=True))


def test_first_address_becomes_primary_and_has_a_summary(create):
    address = create(postal_code="01305-000", complement="apto 12", neighborhood="Consolação")
    assert address["is_primary"] is True
    assert address["postal_code"] == "01305000"
    assert address["summary"] == "Rua Augusta, 100 - apto 12 - Consolação, São Paulo/SP"


def test_address_without_number_reads_sn(create):
    assert create(number="")["summary"] == "Rua Augusta, s/n, São Paulo/SP"


def test_invalid_postal_code_is_rejected(client, customer):
    payload = {
        "customer": str(customer.id),
        "street": "Rua A",
        "city": "São Paulo",
        "state": "SP",
        "postal_code": "123",
    }
    response = client.post(URL, payload, format="json")
    assert response.status_code == 400
    assert "postal_code" in response.json()


def test_marking_primary_moves_the_mark(client, create, customer):
    home = create(label="Casa")
    shop = create(label="Loja")
    assert shop["is_primary"] is False

    response = client.patch(f"{URL}{shop['id']}/", {"is_primary": True}, format="json")
    assert response.json()["is_primary"] is True
    assert [str(pk) for pk in primary_ids(customer)] == [shop["id"]]
    assert client.get(f"{URL}{home['id']}/").json()["is_primary"] is False


def test_deactivating_primary_promotes_the_oldest_active(client, create, customer):
    home = create(label="Casa")
    shop = create(label="Loja")

    response = client.patch(f"{URL}{home['id']}/", {"is_active": False}, format="json")
    assert response.json()["is_primary"] is False
    assert [str(pk) for pk in primary_ids(customer)] == [shop["id"]]


def test_inactive_address_cannot_be_primary(client, create):
    create(label="Casa")
    shop = create(label="Loja")
    response = client.patch(f"{URL}{shop['id']}/", {"is_active": False, "is_primary": True}, format="json")
    assert response.json()["is_primary"] is False


def test_list_filters_by_customer_and_active(client, create, tenant, customer):
    other = Customer.objects.create(tenant=tenant, full_name="Bia")
    create(label="Casa")
    old = create(label="Antigo")
    client.patch(f"{URL}{old['id']}/", {"is_active": False}, format="json")
    create(customer=str(other.id), label="Dela")

    labels = [a["label"] for a in client.get(URL, {"customer": str(customer.id)}).json()["results"]]
    assert sorted(labels) == ["Antigo", "Casa"]
    active = client.get(URL, {"customer": str(customer.id), "active": "1"}).json()["results"]
    assert [a["label"] for a in active] == ["Casa"]


def test_address_cannot_move_to_another_customer(client, create, tenant):
    other = Customer.objects.create(tenant=tenant, full_name="Bia")
    address = create()
    response = client.patch(f"{URL}{address['id']}/", {"customer": str(other.id)}, format="json")
    assert response.status_code == 400
    assert "customer" in response.json()


def test_addresses_cannot_be_deleted(client, create):
    assert client.delete(f"{URL}{create()['id']}/").status_code == 405


def test_other_tenants_addresses_are_invisible_and_unusable(client, other_tenant):
    foreign_customer = Customer.objects.create(tenant=other_tenant, full_name="Beto")
    foreign = Address.objects.create(
        tenant=other_tenant, customer=foreign_customer, street="Rua B", city="Santos", state="SP", is_primary=True
    )

    assert client.get(URL).json()["results"] == []
    assert client.get(f"{URL}{foreign.id}/").status_code == 404
    assert client.patch(f"{URL}{foreign.id}/", {"label": "x"}, format="json").status_code == 404
    payload = {"customer": str(foreign_customer.id), "street": "Rua C", "city": "Santos", "state": "SP"}
    response = client.post(URL, payload, format="json")
    assert response.status_code == 400
    assert "customer" in response.json()
