import pytest
from django.test import override_settings
from rest_framework.test import APIClient

from audit.models import AuditLog
from crm.models import Customer

pytestmark = [pytest.mark.django_db, pytest.mark.usefixtures("_service_token")]

URL = "/internal/v1/customers/resolve/"
TOKEN = "token-de-teste"


@pytest.fixture
def _service_token():
    with override_settings(INTERNAL_SERVICE_TOKEN=TOKEN):
        yield


@pytest.fixture
def service():
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {TOKEN}")
    return client


def resolve(client, tenant, phone="5511987654321", **extra):
    payload = {"tenant_id": str(tenant.id), "phone": phone, "name": "Ana", "channel": "whatsapp", **extra}
    return client.post(URL, payload, format="json")


@pytest.mark.parametrize("header", [None, "Bearer errado", f"Token {TOKEN}"])
def test_requires_service_token(tenant, header):
    client = APIClient()
    if header:
        client.credentials(HTTP_AUTHORIZATION=header)
    assert resolve(client, tenant).status_code == 403


def test_user_jwt_is_not_accepted(tenant, make_member, api_for):
    user_client = api_for(make_member(tenant).user)
    assert resolve(user_client, tenant).status_code == 403


def test_creates_lead_once_and_audits(service, tenant):
    first = resolve(service, tenant, phone="(11) 98765-4321")
    assert first.status_code == 201
    assert first.json()["created"] is True
    assert first.json()["status"] == "lead"

    second = resolve(service, tenant)
    assert second.status_code == 200
    assert second.json() == {**first.json(), "created": False}

    customer = Customer.objects.get()
    assert (customer.tenant, customer.phone, customer.source) == (tenant, "5511987654321", "whatsapp")
    log = AuditLog.objects.get(action="crm.lead_created_from_conversation")
    assert log.tenant == tenant and log.actor is None


def test_existing_customer_is_returned_not_duplicated(service, tenant, other_tenant):
    existing = Customer.objects.create(tenant=tenant, full_name="Ana Souza", phone="5511987654321", status="active")
    body = resolve(service, tenant).json()
    assert body["customer_id"] == str(existing.id)
    assert body["status"] == "active"
    # Same phone in another tenant is a different customer.
    assert resolve(service, other_tenant).json()["customer_id"] != str(existing.id)


def test_inactive_tenant_is_404(service, tenant):
    tenant.is_active = False
    tenant.save()
    assert resolve(service, tenant).status_code == 404


def test_invalid_phone_is_400(service, tenant):
    assert resolve(service, tenant, phone="123").status_code == 400
