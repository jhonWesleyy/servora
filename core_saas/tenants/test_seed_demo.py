import pytest
from django.core.management import CommandError, call_command
from django.test import override_settings

from identity.models import User
from quotes.models import Quote
from scheduling.models import Appointment
from tenants.models import Tenant
from work_orders.models import WorkOrder

pytestmark = pytest.mark.django_db


@override_settings(DEBUG=True)
def test_seed_demo_is_idempotent():
    call_command("seed_demo")
    count = Appointment.objects.count()
    call_command("seed_demo")

    tenant = Tenant.objects.get(slug="clima-demo")
    assert User.objects.get(email="demo@atendepro.local").memberships.get().tenant == tenant
    assert Appointment.objects.count() == count
    # One quote waiting for the customer's answer, one already turned into a work order; never duplicated.
    assert sorted(Quote.objects.filter(tenant=tenant).values_list("status", flat=True)) == ["converted", "sent"]
    assert WorkOrder.objects.filter(tenant=tenant).count() == 1


@override_settings(DEBUG=False)
def test_seed_demo_refuses_outside_debug():
    with pytest.raises(CommandError):
        call_command("seed_demo")
