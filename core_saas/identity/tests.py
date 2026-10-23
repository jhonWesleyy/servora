import pytest

from identity.models import User
from permissions.roles import Role, permissions_for
from scheduling.models import Professional

pytestmark = pytest.mark.django_db


def test_create_user_normalizes_email():
    user = User.objects.create_user("Joao@Example.COM", "s3nha-forte!")
    assert user.email == "joao@example.com"
    assert user.check_password("s3nha-forte!")
    assert not user.is_staff


def test_create_superuser_is_internal_staff():
    user = User.objects.create_superuser("root@example.com", "s3nha-forte!")
    assert user.is_staff and user.is_superuser


def test_me_lists_only_active_memberships(tenant, other_tenant, make_member, api_for):
    member = make_member(tenant, role=Role.OWNER)
    other_tenant.is_active = False
    other_tenant.save()
    member.user.memberships.create(tenant=other_tenant, role=Role.STAFF)

    response = api_for(member.user).get("/api/v1/me/")

    assert response.status_code == 200
    body = response.json()
    assert body["email"] == member.user.email
    assert body["memberships"] == [
        {
            "tenant_id": str(tenant.id),
            "tenant_name": tenant.name,
            "tenant_slug": "alfa",
            "role": "owner",
            "permissions": permissions_for("owner"),
            "professional_id": None,
        }
    ]


def test_members_are_scoped_to_current_tenant(tenant, other_tenant, make_member, api_for):
    admin = make_member(tenant, role=Role.ADMIN)
    make_member(tenant, role=Role.STAFF)
    foreign = make_member(other_tenant, role=Role.STAFF)
    client = api_for(admin.user, tenant)

    response = client.get("/api/v1/members/")

    assert response.status_code == 200
    emails = {m["email"] for m in response.json()["results"]}
    assert emails == {"admin-alfa@example.com", "staff-alfa@example.com"}
    assert client.get(f"/api/v1/members/{foreign.id}/").status_code == 404


def test_staff_cannot_list_members(tenant, make_member, api_for):
    member = make_member(tenant, role=Role.STAFF)
    assert api_for(member.user, tenant).get("/api/v1/members/").status_code == 403


def test_me_exposes_permissions_per_membership(tenant, make_member, api_for):
    owner = make_member(tenant, role=Role.OWNER)
    body = api_for(owner.user).get("/api/v1/me/").json()
    permissions = body["memberships"][0]["permissions"]
    assert "scheduling.configure" in permissions and "*" not in permissions

    staff = make_member(tenant, role=Role.STAFF, email="staff2@example.com")
    staff_permissions = api_for(staff.user).get("/api/v1/me/").json()["memberships"][0]["permissions"]
    assert "scheduling.manage" in staff_permissions
    assert "scheduling.configure" not in staff_permissions


def test_me_shows_the_linked_active_technician(tenant, make_member, api_for):
    member = make_member(tenant, role=Role.STAFF)
    client = api_for(member.user)
    assert client.get("/api/v1/me/").json()["memberships"][0]["professional_id"] is None

    technician = Professional.objects.create(tenant=tenant, name="Carlos", membership=member)
    assert client.get("/api/v1/me/").json()["memberships"][0]["professional_id"] == str(technician.id)

    technician.is_active = False
    technician.save()
    assert client.get("/api/v1/me/").json()["memberships"][0]["professional_id"] is None
