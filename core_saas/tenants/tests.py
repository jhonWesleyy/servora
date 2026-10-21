import pytest

from audit.models import AuditLog
from permissions.roles import Role

pytestmark = pytest.mark.django_db

URL = "/api/v1/tenant/"


def test_requires_authentication(client):
    assert client.get(URL).status_code == 401


def test_requires_tenant_header(tenant, make_member, api_for):
    member = make_member(tenant)
    assert api_for(member.user).get(URL).status_code == 403


def test_header_for_foreign_tenant_is_rejected(tenant, other_tenant, make_member, api_for):
    member = make_member(tenant)
    assert api_for(member.user, other_tenant).get(URL).status_code == 403


def test_inactive_membership_is_rejected(tenant, make_member, api_for):
    member = make_member(tenant, is_active=False)
    assert api_for(member.user, tenant).get(URL).status_code == 403


def test_inactive_tenant_is_rejected(tenant, make_member, api_for):
    member = make_member(tenant)
    tenant.is_active = False
    tenant.save()
    assert api_for(member.user, tenant).get(URL).status_code == 403


def test_member_reads_current_tenant(tenant, make_member, api_for):
    member = make_member(tenant)
    response = api_for(member.user, tenant).get(URL)
    assert response.status_code == 200
    assert response.json()["id"] == str(tenant.id)


def test_staff_cannot_update_tenant(tenant, make_member, api_for):
    member = make_member(tenant, role=Role.STAFF)
    assert api_for(member.user, tenant).patch(URL, {"name": "Outro"}, format="json").status_code == 403


def test_admin_updates_tenant_and_is_audited(tenant, make_member, api_for):
    member = make_member(tenant, role=Role.ADMIN)
    payload = {"name": "Alfa Premium", "segment": "hvac", "slug": "hack"}
    response = api_for(member.user, tenant).patch(URL, payload, format="json")

    assert response.status_code == 200
    tenant.refresh_from_db()
    assert (tenant.name, tenant.segment) == ("Alfa Premium", "hvac")
    assert tenant.slug == "alfa"  # read-only

    log = AuditLog.objects.get(action="tenant.updated")
    assert log.tenant == tenant
    assert log.actor == member.user
    assert log.changes == {"name": "Alfa Premium", "segment": "hvac"}

    # Only the technical-service segments exist (ADR 0008).
    old = api_for(member.user, tenant).patch(URL, {"segment": "barbershop"}, format="json")
    assert old.status_code == 400 and "segment" in old.json()


def test_accent_color_must_be_hex(tenant, make_member, api_for):
    client = api_for(make_member(tenant, role=Role.ADMIN).user, tenant)
    bad = client.patch(URL, {"settings": {"accent_color": "red; background:url(x)"}}, format="json")
    assert bad.status_code == 400
    good = client.patch(URL, {"settings": {"accent_color": "#1E7A6A"}}, format="json")
    assert good.status_code == 200
    assert good.json()["settings"]["accent_color"] == "#1E7A6A"
