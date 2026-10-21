"""Aprovação do orçamento pelo cliente: o link vale para um envio, mostra só o que o cliente
precisa para decidir e, aprovado, abre a ordem de serviço sozinho."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from audit.models import AuditLog
from crm.models import Customer
from permissions.roles import Role
from quotes.models import Quote
from scheduling.models import Service
from work_orders.models import WorkOrder

pytestmark = pytest.mark.django_db

URL = "/api/v1/quotes/"


@pytest.fixture
def client(tenant, make_member, api_for):
    return api_for(make_member(tenant, role=Role.STAFF).user, tenant)


@pytest.fixture
def sent_quote(client, tenant):
    customer = Customer.objects.create(tenant=tenant, full_name="Ana Souza", phone="11988887777", status="lead")
    cleaning = Service.objects.create(
        tenant=tenant, name="Limpeza de split", duration_minutes=90, price=Decimal("220.00")
    )
    payload = {
        "customer": str(customer.id),
        "notes": "Inclui higienização da bandeja.",
        "valid_until": str(timezone.localdate() + timedelta(days=10)),
        "items": [
            {"service": str(cleaning.id), "quantity": "2"},
            {"description": "Gás R-410A (kg)", "quantity": "1", "unit_price": "90.00"},
        ],
    }
    quote = client.post(URL, payload, format="json").json()
    sent = client.post(f"{URL}{quote['id']}/send/").json()
    assert sent["approval_url"].startswith("http://localhost:5173/orcamento/")
    return sent


def public(quote, suffix=""):
    token = quote["approval_url"].rsplit("/", 1)[1]
    return f"/api/v1/public/quotes/{token}/{suffix}"


def test_customer_sees_only_what_they_need_to_decide(sent_quote, tenant):
    body = APIClient().get(public(sent_quote)).json()
    assert body["business_name"] == tenant.name and body["customer_first_name"] == "Ana"
    assert [item["description"] for item in body["items"]] == ["Limpeza de split", "Gás R-410A (kg)"]
    assert (body["total"], body["status"], body["can_respond"]) == ("530.00", "sent", True)
    # Nothing that identifies or reaches the customer, nor internal ids.
    assert "phone" not in str(body) and "11988887777" not in str(body) and sent_quote["id"] not in str(body)


def test_approving_opens_the_work_order(sent_quote):
    response = APIClient().post(public(sent_quote, "approve/"))
    assert response.status_code == 200
    assert (response.json()["status"], response.json()["can_respond"]) == ("approved", False)

    quote = Quote.objects.get(pk=sent_quote["id"])
    assert quote.status == "converted" and quote.customer.status == "active"
    work_order = WorkOrder.objects.get(quote=quote)
    assert work_order.total == Decimal("530.00") and work_order.items.count() == 2
    approved = AuditLog.objects.get(action="quotes.quote_approved")
    assert approved.actor is None and approved.changes["by"] == "customer" and approved.tenant == quote.tenant
    assert AuditLog.objects.filter(action="quotes.quote_converted").exists()

    # Answering twice changes nothing.
    assert APIClient().post(public(sent_quote, "approve/")).status_code == 400
    assert WorkOrder.objects.filter(quote=quote).count() == 1


def test_rejecting_keeps_the_reason(sent_quote):
    response = APIClient().post(public(sent_quote, "reject/"), {"reason": "Achei caro."}, format="json")
    assert response.status_code == 200 and response.json()["status"] == "rejected"
    quote = Quote.objects.get(pk=sent_quote["id"])
    assert quote.rejection_reason == "Achei caro." and not WorkOrder.objects.filter(quote=quote).exists()


def test_a_revised_quote_kills_the_old_link(client, sent_quote):
    old_link = public(sent_quote)
    client.post(f"{URL}{sent_quote['id']}/revise/")
    assert APIClient().get(old_link).status_code == 404
    resent = client.post(f"{URL}{sent_quote['id']}/send/").json()
    assert APIClient().get(old_link).status_code == 404
    assert APIClient().post(public(resent, "approve/")).status_code == 200


def test_expired_quotes_cannot_be_approved(sent_quote):
    Quote.objects.filter(pk=sent_quote["id"]).update(valid_until=timezone.localdate() - timedelta(days=1))
    body = APIClient().get(public(sent_quote)).json()
    assert body["is_expired"] and not body["can_respond"]
    response = APIClient().post(public(sent_quote, "approve/"))
    assert response.status_code == 400 and "validade" in str(response.json())


def test_forged_links_and_inactive_companies_get_nothing(sent_quote, tenant):
    assert APIClient().get("/api/v1/public/quotes/forjado/").status_code == 404
    tenant.is_active = False
    tenant.save()
    assert APIClient().get(public(sent_quote)).status_code == 404


def test_only_sent_quotes_have_a_link(client, sent_quote):
    draft = client.post(f"{URL}{sent_quote['id']}/revise/").json()
    assert draft["approval_url"] is None
