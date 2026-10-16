import pytest
from django.core.management import CommandError, call_command
from django.test import override_settings

from identity.models import User
from scheduling.models import Appointment
from tenants.models import Tenant

pytestmark = pytest.mark.django_db


@override_settings(DEBUG=True)
def test_seed_demo_is_idempotent():
    call_command("seed_demo")
    count = Appointment.objects.count()
    call_command("seed_demo")

    tenant = Tenant.objects.get(slug="barbearia-demo")
    assert User.objects.get(email="demo@atendepro.local").memberships.get().tenant == tenant
    assert Appointment.objects.count() == count


@override_settings(DEBUG=False)
def test_seed_demo_refuses_outside_debug():
    with pytest.raises(CommandError):
        call_command("seed_demo")
