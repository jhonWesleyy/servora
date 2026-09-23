import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from identity.models import Membership, User
from permissions.roles import Role
from tenants.models import Tenant


@pytest.fixture(autouse=True)
def _clear_cache():
    """Throttle counters live in the cache; don't let them leak between tests."""
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def tenant():
    return Tenant.objects.create(name="Barbearia Alfa", slug="alfa")


@pytest.fixture
def other_tenant():
    return Tenant.objects.create(name="Barbearia Beta", slug="beta")


@pytest.fixture
def make_member():
    def make(tenant, role=Role.STAFF, email=None, **membership_fields):
        user = User.objects.create_user(email or f"{role}-{tenant.slug}@example.com", "s3nha-forte!")
        return Membership.objects.create(tenant=tenant, user=user, role=role, **membership_fields)

    return make


@pytest.fixture
def api_for():
    """An authenticated client acting inside `tenant` (pass tenant=None to omit the header)."""

    def make(user, tenant=None):
        client = APIClient()
        client.force_authenticate(user)
        if tenant is not None:
            client.credentials(HTTP_X_TENANT_ID=str(tenant.id))
        return client

    return make
