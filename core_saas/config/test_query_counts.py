"""O número de consultas das listas principais não pode crescer com o número de linhas.

Cada teste mede a lista com um atendimento completo e de novo com vários; se alguém tirar um
`select_related`/`prefetch_related` (ou um serializer passar a buscar algo por linha), a
contagem muda e o teste mostra as consultas a mais. Fica em `config` porque cruza vários apps.
"""

from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from crm.addresses import save_address
from crm.models import Address, Customer, Tag
from permissions.roles import Role
from scheduling.models import Professional, Service, WorkingHours

pytestmark = pytest.mark.django_db

EXTRA_ROWS = 4


@pytest.fixture
def day():
    """A próxima segunda-feira, dia em que o técnico trabalha."""
    today = timezone.localdate()
    return today + timedelta(days=(7 - today.weekday()) or 7)


@pytest.fixture
def client(tenant, make_member, api_for):
    return api_for(make_member(tenant, role=Role.OWNER).user, tenant)


@pytest.fixture
def populate(tenant, client, day):
    """Cria atendimentos completos: cliente com tag e endereço, orçamento enviado, OS e visita ligada a ela."""
    service = Service.objects.create(tenant=tenant, name="Limpeza de split", duration_minutes=30, price=Decimal("50"))
    tag = Tag.objects.create(tenant=tenant, name="Contrato")
    created = 0

    def make(count):
        nonlocal created
        for _ in range(count):
            # Um técnico por atendimento, para as visitas não disputarem horário.
            technician = Professional.objects.create(tenant=tenant, name=f"Técnico {created}")
            technician.services.add(service)
            WorkingHours.objects.create(
                tenant=tenant, professional=technician, weekday=day.weekday(), start_time=time(8), end_time=time(18)
            )
            phone = f"1199999{created:04d}"
            customer = Customer.objects.create(tenant=tenant, full_name=f"Cliente {created}", phone=phone)
            customer.tags.add(tag)
            address = Address(tenant=tenant, customer=customer, street="Rua A", number=str(created), city="São Paulo")
            save_address(address)

            items = [
                {"service": str(service.id), "quantity": "1"},
                {"description": "Peça", "quantity": "1", "unit_price": "10"},
            ]
            quote = client.post("/api/v1/quotes/", {"customer": str(customer.id), "items": items}, format="json")
            assert quote.status_code == 201, quote.json()
            assert client.post(f"/api/v1/quotes/{quote.json()['id']}/send/").status_code == 200

            payload = {"customer": str(customer.id), "assigned_to": str(technician.id), "items": items}
            work_order = client.post("/api/v1/work-orders/", payload, format="json")
            assert work_order.status_code == 201, work_order.json()

            starts_at = datetime.combine(day, time(10), tzinfo=tenant.tzinfo)
            visit = {
                "customer": str(customer.id),
                "professional": str(technician.id),
                "service": str(service.id),
                "starts_at": starts_at.isoformat(),
                "work_order": work_order.json()["id"],
            }
            response = client.post("/api/v1/scheduling/appointments/", visit, format="json")
            assert response.status_code == 201, response.json()
            created += 1

    return make


def count_queries(client, url):
    with CaptureQueriesContext(connection) as queries:
        response = client.get(url)
    assert response.status_code == 200, response.json()
    return len(queries), queries


def assert_constant_queries(client, populate, url):
    populate(1)
    baseline, _ = count_queries(client, url)
    populate(EXTRA_ROWS)
    total, queries = count_queries(client, url)
    sql = "\n".join(q["sql"] for q in queries.captured_queries)
    assert total == baseline, f"{url}: {baseline} consultas com 1 linha, {total} com {1 + EXTRA_ROWS}\n{sql}"


def test_agenda_do_dia(client, populate, day):
    url = f"/api/v1/scheduling/appointments/?date_from={day}&date_to={day}"
    assert_constant_queries(client, populate, url)


def test_clientes(client, populate):
    assert_constant_queries(client, populate, "/api/v1/crm/customers/")


def test_orcamentos(client, populate):
    assert_constant_queries(client, populate, "/api/v1/quotes/")


def test_ordens_de_servico(client, populate):
    assert_constant_queries(client, populate, "/api/v1/work-orders/")
