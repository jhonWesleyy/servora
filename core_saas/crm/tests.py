import pytest

from audit.models import AuditLog
from crm.models import CommunicationConsent, Customer, Tag
from permissions.roles import Role

pytestmark = pytest.mark.django_db

URL = "/api/v1/crm/customers/"


@pytest.fixture
def staff(tenant, make_member):
    return make_member(tenant, role=Role.STAFF)


@pytest.fixture
def client(staff, tenant, api_for):
    return api_for(staff.user, tenant)


def test_create_customer_normalizes_phone(client):
    response = client.post(URL, {"full_name": "Ana", "phone": "+55 (11) 98765-4321"}, format="json")
    assert response.status_code == 201
    assert response.json()["phone"] == "5511987654321"

    response = client.post(URL, {"full_name": "Bia", "phone": "(11) 3333-4444"}, format="json")
    assert response.json()["phone"] == "551133334444"


def test_invalid_phone_is_rejected(client):
    assert client.post(URL, {"full_name": "Ana", "phone": "123"}, format="json").status_code == 400


def test_phone_is_unique_per_tenant_only(client, tenant, other_tenant):
    Customer.objects.create(tenant=other_tenant, full_name="Outro", phone="5511987654321")
    assert client.post(URL, {"full_name": "Ana", "phone": "11987654321"}, format="json").status_code == 201
    response = client.post(URL, {"full_name": "Ana 2", "phone": "11987654321"}, format="json")
    assert response.status_code == 400
    assert "phone" in response.json()


def test_cannot_attach_tag_from_another_tenant(client, other_tenant):
    foreign_tag = Tag.objects.create(tenant=other_tenant, name="VIP")
    response = client.post(URL, {"full_name": "Ana", "tags": [str(foreign_tag.id)]}, format="json")
    assert response.status_code == 400
    assert "tags" in response.json()


def test_list_is_scoped_and_searchable(client, tenant, other_tenant):
    Customer.objects.create(tenant=tenant, full_name="Ana Souza", phone="5511987654321")
    Customer.objects.create(tenant=tenant, full_name="Bruno Lima")
    Customer.objects.create(tenant=other_tenant, full_name="Ana de Outra Empresa")

    names = {c["full_name"] for c in client.get(URL).json()["results"]}
    assert names == {"Ana Souza", "Bruno Lima"}

    by_phone = client.get(URL, {"q": "98765-4321"}).json()["results"]
    assert [c["full_name"] for c in by_phone] == ["Ana Souza"]


def test_malformed_uuid_filter_is_a_400(client):
    assert client.get(URL, {"tag": "not-a-uuid"}).status_code == 400


def test_customers_cannot_be_deleted(client, tenant):
    customer = Customer.objects.create(tenant=tenant, full_name="Ana")
    assert client.delete(f"{URL}{customer.id}/").status_code == 405


def test_consent_is_upserted_and_audited(client, tenant, staff):
    customer = Customer.objects.create(tenant=tenant, full_name="Ana")
    consent_url = f"{URL}{customer.id}/consents/"

    response = client.post(consent_url, {"channel": "whatsapp", "granted": True, "source": "balcão"}, format="json")
    assert response.status_code == 200
    response = client.post(consent_url, {"channel": "whatsapp", "granted": False}, format="json")
    assert response.status_code == 200

    consent = CommunicationConsent.objects.get(customer=customer)
    assert consent.granted is False
    assert consent.tenant == tenant
    logs = AuditLog.objects.filter(action="crm.consent_changed").order_by("created_at")
    assert [log.changes["granted"] for log in logs] == [True, False]
    assert all(log.actor == staff.user and log.tenant == tenant for log in logs)
    assert client.get(f"{URL}{customer.id}/").json()["consents"][0]["granted"] is False


def test_tag_names_are_unique_case_insensitive(client):
    assert client.post("/api/v1/crm/tags/", {"name": "VIP"}, format="json").status_code == 201
    assert client.post("/api/v1/crm/tags/", {"name": "vip"}, format="json").status_code == 400
