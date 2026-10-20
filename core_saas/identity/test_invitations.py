import re
from datetime import timedelta

import pytest
from django.conf import settings
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from audit.models import AuditLog
from emails.models import OutgoingEmail
from identity.invitations import hash_token
from identity.models import Invitation, Membership, User
from permissions.roles import Role
from scheduling.models import Professional

pytestmark = pytest.mark.django_db

INVITATIONS = "/api/v1/invitations/"
MEMBERS = "/api/v1/members/"
COOKIE = settings.JWT_REFRESH_COOKIE["key"]


def public(token, suffix=""):
    return f"/api/v1/auth/invitations/{token}/{suffix}"


@pytest.fixture
def owner(tenant, make_member):
    return make_member(tenant, role=Role.OWNER)


@pytest.fixture
def owner_client(owner, tenant, api_for):
    return api_for(owner.user, tenant)


def invite(client, email="nova@example.com", role=Role.STAFF):
    return client.post(INVITATIONS, {"email": email, "role": role}, format="json")


def cooldown_over():
    """Time passes: one invitation e-mail per address every few minutes."""
    cache.clear()


def emailed_link(email):
    """Token and e-mail proof from the latest invitation e-mail queued for `email`."""
    body = OutgoingEmail.objects.filter(to=email, kind="identity.invitation").latest("created_at").body_text
    match = re.search(r"/convite/([\w-]+)\?e=(\S+)", body)
    assert match is not None
    return match.group(1), match.group(2)


def test_the_invitation_goes_to_the_invited_address_with_its_proof(owner_client, tenant):
    response = invite(owner_client, email="Nova@Example.com", role=Role.ADMIN).json()
    email = OutgoingEmail.objects.get(kind="identity.invitation")
    assert email.to == "nova@example.com" and email.tenant == tenant
    assert tenant.name in email.subject and "administrador" in email.body_text
    token, proof = emailed_link("nova@example.com")
    # The inviter gets the same link, but never the proof that only travels by e-mail.
    assert token == response["token"] and proof not in str(response)
    assert f'href="{settings.PUBLIC_APP_URL}/convite/{token}?e={proof}"' in email.body_html


def test_accepting_from_the_email_confirms_the_address(owner_client):
    invite(owner_client)
    token, proof = emailed_link("nova@example.com")
    body = {"full_name": "Nova", "password": "s3nha-forte!", "email_proof": proof}
    assert APIClient().post(public(token, "accept/"), body, format="json").status_code == 200
    assert User.objects.get(email="nova@example.com").email_confirmed
    assert not OutgoingEmail.objects.filter(kind="identity.email_confirmation").exists()


def test_a_copied_link_creates_an_account_that_still_needs_confirmation(owner_client):
    token = invite(owner_client).json()["token"]
    body = {"full_name": "Nova", "password": "s3nha-forte!", "email_proof": "forjada"}
    assert APIClient().post(public(token, "accept/"), body, format="json").status_code == 200
    assert User.objects.get(email="nova@example.com").email_confirmed is False
    assert OutgoingEmail.objects.filter(kind="identity.email_confirmation", to="nova@example.com").exists()


def test_invitation_e_mails_cannot_flood_an_inbox(owner_client, tenant, other_tenant, make_member, api_for):
    first = invite(owner_client, email="alvo@example.com").json()
    # Creating or resending right away is refused, and no second e-mail goes out.
    again = invite(owner_client, email="ALVO@example.com")
    assert again.status_code == 429 and "Espere alguns minutos" in again.json()["detail"]
    assert owner_client.post(f"{INVITATIONS}{first['id']}/resend/").status_code == 429
    assert OutgoingEmail.objects.filter(to="alvo@example.com").count() == 1
    # The original link keeps working.
    assert APIClient().get(public(first["token"])).status_code == 200

    # Another company is never blocked by (nor learns about) this one's invitation.
    other_owner = api_for(make_member(other_tenant, role=Role.OWNER).user, other_tenant)
    assert invite(other_owner, email="alvo@example.com").status_code == 201

    # A refused invite (an admin can't invite an owner) doesn't use up the address's turn.
    admin = api_for(make_member(tenant, role=Role.ADMIN).user, tenant)
    assert invite(admin, email="outro@example.com", role=Role.OWNER).status_code == 400
    assert invite(owner_client, email="outro@example.com", role=Role.OWNER).status_code == 201


def test_each_person_has_an_hourly_cap_on_invitations(owner_client):
    rate = int(settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["invitations"].split("/")[0])
    for n in range(rate):
        assert invite(owner_client, email=f"p{n}@example.com").status_code == 201
    assert invite(owner_client, email="mais-um@example.com").status_code == 429
    # Listing is never throttled.
    assert owner_client.get(INVITATIONS).status_code == 200


def test_invite_token_is_shown_once_and_only_its_hash_is_stored(owner_client, tenant):
    response = invite(owner_client, email="Nova@Example.com")
    assert response.status_code == 201
    token = response.json()["token"]

    invitation = Invitation.objects.get(tenant=tenant)
    assert invitation.email == "nova@example.com"
    assert invitation.token_hash == hash_token(token) != token
    listed = owner_client.get(INVITATIONS).json()["results"]
    assert [i["email"] for i in listed] == ["nova@example.com"] and "token" not in listed[0]
    assert AuditLog.objects.filter(action="identity.invitation_created").exists()


def test_who_may_invite(tenant, make_member, api_for, owner_client):
    staff = make_member(tenant, role=Role.STAFF)
    admin = make_member(tenant, role=Role.ADMIN)
    assert invite(api_for(staff.user, tenant)).status_code == 403
    assert invite(api_for(admin.user, tenant), role=Role.ADMIN).status_code == 201
    response = invite(api_for(admin.user, tenant), email="dono@example.com", role=Role.OWNER)
    assert response.status_code == 400 and "role" in response.json()
    # Someone already on the team isn't invited again.
    assert invite(owner_client, email=staff.user.email).status_code == 400


def test_new_person_accepts_and_is_logged_in(owner_client, tenant):
    token = invite(owner_client).json()["token"]
    client = APIClient()

    preview = client.get(public(token)).json()
    assert preview["tenant_name"] == tenant.name and preview["has_account"] is False

    weak = client.post(public(token, "accept/"), {"full_name": "Nova", "password": "123"}, format="json")
    assert weak.status_code == 400 and "password" in weak.json()

    response = client.post(
        public(token, "accept/"), {"full_name": "Nova Pessoa", "password": "s3nha-forte!"}, format="json"
    )
    assert response.status_code == 200
    assert response.json()["tenant_id"] == str(tenant.id)
    assert response.cookies[COOKIE]["httponly"]
    user = User.objects.get(email="nova@example.com")
    assert user.full_name == "Nova Pessoa"
    assert Membership.objects.get(tenant=tenant, user=user).role == Role.STAFF

    client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.json()['access']}")
    assert client.get("/api/v1/me/").json()["memberships"][0]["tenant_id"] == str(tenant.id)
    # Single use.
    assert APIClient().get(public(token)).status_code == 404
    assert AuditLog.objects.filter(action="identity.invitation_accepted", actor=user, tenant=tenant).exists()


def test_existing_account_must_confirm_its_password(owner_client, tenant, other_tenant, make_member):
    elsewhere = make_member(other_tenant, role=Role.OWNER, email="carla@example.com")
    token = invite(owner_client, email="carla@example.com").json()["token"]
    client = APIClient()
    assert client.get(public(token)).json()["has_account"] is True

    wrong = client.post(public(token, "accept/"), {"password": "outra-senha"}, format="json")
    assert wrong.status_code == 400
    assert AuditLog.objects.filter(action="auth.invitation_failed", tenant=tenant).exists()
    assert not Membership.objects.filter(tenant=tenant, user=elsewhere.user).exists()

    assert client.post(public(token, "accept/"), {"password": "s3nha-forte!"}, format="json").status_code == 200
    assert Membership.objects.filter(user=elsewhere.user, is_active=True).count() == 2
    elsewhere.user.refresh_from_db()
    assert elsewhere.user.full_name == ""  # an existing account keeps its data


def test_expired_revoked_and_replaced_links_stop_working(owner_client, tenant):
    expired = invite(owner_client, email="a@example.com").json()["token"]
    Invitation.objects.filter(email="a@example.com").update(expires_at=timezone.now() - timedelta(minutes=1))
    assert APIClient().get(public(expired)).status_code == 404

    revoked = invite(owner_client, email="b@example.com").json()
    assert owner_client.delete(f"{INVITATIONS}{revoked['id']}/").status_code == 204
    assert APIClient().post(public(revoked["token"], "accept/"), {}, format="json").status_code == 404

    first = invite(owner_client, email="c@example.com").json()
    cooldown_over()
    second = owner_client.post(f"{INVITATIONS}{first['id']}/resend/").json()
    assert APIClient().get(public(first["token"])).status_code == 404
    assert APIClient().get(public(second["token"])).status_code == 200
    # Expired invites stay listed (to send a new link); revoked and replaced ones don't.
    listed = {i["email"]: i["status"] for i in owner_client.get(INVITATIONS).json()["results"]}
    assert listed == {"a@example.com": "expired", "c@example.com": "pending"}


def test_invitations_are_scoped_to_the_tenant(owner_client, other_tenant, make_member, api_for):
    invitation = invite(owner_client).json()
    outsider = api_for(make_member(other_tenant, role=Role.OWNER).user, other_tenant)
    assert outsider.get(INVITATIONS).json()["results"] == []
    assert outsider.delete(f"{INVITATIONS}{invitation['id']}/").status_code == 404
    assert outsider.post(f"{INVITATIONS}{invitation['id']}/resend/").status_code == 404


def test_member_role_and_access_changes(tenant, other_tenant, owner, owner_client, make_member, api_for):
    admin = make_member(tenant, role=Role.ADMIN)
    staff = make_member(tenant, role=Role.STAFF)
    admin_client = api_for(admin.user, tenant)

    assert admin_client.patch(f"{MEMBERS}{staff.id}/", {"role": Role.ADMIN}, format="json").status_code == 200
    assert admin_client.patch(f"{MEMBERS}{admin.id}/", {"role": Role.STAFF}, format="json").status_code == 400
    assert admin_client.patch(f"{MEMBERS}{owner.id}/", {"is_active": False}, format="json").status_code == 400
    assert admin_client.patch(f"{MEMBERS}{staff.id}/", {"role": Role.OWNER}, format="json").status_code == 400
    assert owner_client.patch(f"{MEMBERS}{owner.id}/", {"is_active": False}, format="json").status_code == 400

    assert owner_client.patch(f"{MEMBERS}{staff.id}/", {"is_active": False}, format="json").status_code == 200
    assert api_for(staff.user, tenant).get("/api/v1/tenant/").status_code == 403
    log = AuditLog.objects.filter(action="identity.member_updated").order_by("created_at").last()
    assert log is not None and log.changes == {"is_active": [True, False]}

    foreign = make_member(other_tenant, role=Role.STAFF)
    assert owner_client.patch(f"{MEMBERS}{foreign.id}/", {"is_active": False}, format="json").status_code == 404


def test_inactive_member_comes_back_through_a_new_invitation(owner_client, tenant, make_member):
    former = make_member(tenant, role=Role.ADMIN, email="volta@example.com", is_active=False)
    token = invite(owner_client, email="volta@example.com").json()["token"]
    assert APIClient().post(public(token, "accept/"), {"password": "s3nha-forte!"}, format="json").status_code == 200
    former.refresh_from_db()
    assert former.is_active and former.role == Role.STAFF


def test_members_show_their_linked_professional(owner_client, tenant, make_member):
    staff = make_member(tenant, role=Role.STAFF)
    Professional.objects.create(tenant=tenant, name="Carlos", membership=staff)
    rows = {m["id"]: m for m in owner_client.get(MEMBERS).json()["results"]}
    assert rows[str(staff.id)]["professional"]["name"] == "Carlos"


def test_admin_cannot_reinvite_a_former_owner(tenant, owner_client, make_member, api_for):
    make_member(tenant, role=Role.OWNER, email="ex-dono@example.com", is_active=False)
    admin = api_for(make_member(tenant, role=Role.ADMIN).user, tenant)
    assert invite(admin, email="ex-dono@example.com").status_code == 400
    assert not Invitation.objects.filter(email="ex-dono@example.com").exists()
    assert invite(owner_client, email="ex-dono@example.com").status_code == 201


def test_accepting_never_changes_an_active_members_role(tenant, owner_client, make_member):
    former = make_member(tenant, role=Role.ADMIN, email="volta@example.com", is_active=False)
    token = invite(owner_client, email="volta@example.com", role=Role.STAFF).json()["token"]
    # Reactivated as owner after the invite went out.
    Membership.objects.filter(pk=former.pk).update(is_active=True, role=Role.OWNER)
    assert APIClient().post(public(token, "accept/"), {"password": "s3nha-forte!"}, format="json").status_code == 200
    former.refresh_from_db()
    assert former.role == Role.OWNER and former.is_active


def test_account_created_from_someone_elses_invite_can_be_reclaimed(
    tenant, other_tenant, owner_client, make_member, api_for
):
    # Company A's owner opens the invite they made for someone else's address.
    token_a = invite(owner_client, email="fulano@example.com").json()["token"]
    squatter = APIClient()
    accepted = squatter.post(
        public(token_a, "accept/"), {"full_name": "Falso", "password": "senha-do-dono-a!"}, format="json"
    )
    assert accepted.status_code == 200
    user = User.objects.get(email="fulano@example.com")
    assert user.email_confirmed is False

    # A copied link alone never takes the account: without the e-mail proof it asks for the password.
    other_owner = api_for(make_member(other_tenant, role=Role.OWNER).user, other_tenant)
    token_b = invite(other_owner, email="fulano@example.com").json()["token"]
    assert APIClient().get(public(token_b)).json()["has_account"] is True
    taken = APIClient().post(
        public(token_b, "accept/"), {"full_name": "X", "password": "outra-senha-123!"}, format="json"
    )
    assert taken.status_code == 400 and user.memberships.filter(tenant=other_tenant).count() == 0

    # The real person opens the link from their inbox: the unconfirmed account counts as new.
    token_b, proof = emailed_link("fulano@example.com")
    real = APIClient()
    preview = real.get(public(token_b), {"e": proof}).json()
    assert preview["has_account"] is False and preview["unconfirmed_account"] is True
    response = real.post(
        public(token_b, "accept/"),
        {"full_name": "Fulano", "password": "minha-senha-real!", "email_proof": proof},
        format="json",
    )
    assert response.status_code == 200

    user.refresh_from_db()
    assert user.full_name == "Fulano" and user.check_password("minha-senha-real!") and user.email_confirmed
    assert not user.check_password("senha-do-dono-a!")
    # The earlier session is over, and the account restarts with only company B: whoever
    # reclaims an account never inherits the companies it could reach before.
    assert squatter.post("/api/v1/auth/refresh/").status_code == 401
    assert list(user.memberships.filter(is_active=True).values_list("tenant", flat=True)) == [other_tenant.id]
    assert AuditLog.objects.filter(action="auth.unconfirmed_account_reclaimed", tenant=tenant).exists()
    assert AuditLog.objects.filter(action="auth.unconfirmed_account_reclaimed", actor=user).exists()


def test_unconfirmed_owner_who_knows_the_password_keeps_other_companies(
    tenant, other_tenant, owner_client, make_member, api_for
):
    # Ana joined company A through a copied link and hasn't confirmed her e-mail yet.
    token_a = invite(owner_client, email="ana@example.com").json()["token"]
    body = {"full_name": "Ana", "password": "senha-da-ana!"}
    assert APIClient().post(public(token_a, "accept/"), body, format="json").status_code == 200
    session_a = APIClient()
    session_a.post("/api/v1/auth/login/", {"email": "ana@example.com", "password": "senha-da-ana!"})

    # Company B invites her by e-mail; she opens it and uses the password she already has.
    other_owner = api_for(make_member(other_tenant, role=Role.OWNER).user, other_tenant)
    invite(other_owner, email="ana@example.com")
    token_b, proof = emailed_link("ana@example.com")
    accepted = APIClient().post(
        public(token_b, "accept/"), {"password": "senha-da-ana!", "email_proof": proof}, format="json"
    )
    assert accepted.status_code == 200

    user = User.objects.get(email="ana@example.com")
    assert user.email_confirmed
    active = set(user.memberships.filter(is_active=True).values_list("tenant", flat=True))
    assert active == {tenant.id, other_tenant.id}
    # Nothing was reclaimed: her existing session still works.
    assert session_a.post("/api/v1/auth/refresh/").status_code == 200
    assert not AuditLog.objects.filter(action="auth.unconfirmed_account_reclaimed").exists()


def test_confirmed_accounts_are_never_reclaimed_by_an_invite(tenant, owner_client, make_member):
    make_member(tenant, role=Role.STAFF, email="ok@example.com", is_active=False)
    token = invite(owner_client, email="ok@example.com").json()["token"]
    response = APIClient().post(
        public(token, "accept/"), {"full_name": "X", "password": "nova-senha-123!"}, format="json"
    )
    assert response.status_code == 400 and "password" in response.json()
    assert User.objects.get(email="ok@example.com").check_password("s3nha-forte!")


def test_accept_rechecks_the_inviters_authority(tenant, owner_client, make_member, api_for):
    admin = make_member(tenant, role=Role.ADMIN)
    admin_client = api_for(admin.user, tenant)

    # The admin who invited loses access before the link is used.
    token = invite(admin_client, email="a@example.com").json()["token"]
    Membership.objects.filter(pk=admin.pk).update(is_active=False)
    response = APIClient().post(public(token, "accept/"), {"full_name": "A", "password": "s3nha-forte!"}, format="json")
    assert response.status_code == 400
    assert not User.objects.filter(email="a@example.com").exists()  # nothing kept
    Membership.objects.filter(pk=admin.pk).update(is_active=True)

    # The invited former member became an owner after the admin's link went out.
    former = make_member(tenant, role=Role.STAFF, email="b@example.com", is_active=False)
    token = invite(admin_client, email="b@example.com").json()["token"]
    Membership.objects.filter(pk=former.pk).update(role=Role.OWNER)
    assert APIClient().post(public(token, "accept/"), {"password": "s3nha-forte!"}, format="json").status_code == 400
    former.refresh_from_db()
    assert former.role == Role.OWNER and not former.is_active


def test_changing_a_member_cancels_their_open_links(tenant, owner_client, make_member):
    former = make_member(tenant, role=Role.STAFF, email="c@example.com", is_active=False)
    token = invite(owner_client, email="c@example.com").json()["token"]
    assert owner_client.patch(f"{MEMBERS}{former.id}/", {"role": Role.ADMIN}, format="json").status_code == 200
    assert APIClient().get(public(token)).status_code == 404


def test_a_demoted_inviter_cannot_still_bring_people_in(tenant, owner_client, make_member, api_for):
    admin = make_member(tenant, role=Role.ADMIN)
    token = invite(api_for(admin.user, tenant), email="d@example.com").json()["token"]

    # Demoted without the PATCH (so the links survive): the accept check alone must refuse.
    Membership.objects.filter(pk=admin.pk).update(role=Role.STAFF)
    response = APIClient().post(public(token, "accept/"), {"full_name": "D", "password": "s3nha-forte!"}, format="json")
    assert response.status_code == 400

    # Demoted through the API: the links they sent are cancelled right away.
    Membership.objects.filter(pk=admin.pk).update(role=Role.ADMIN)
    cooldown_over()
    token = (
        api_for(admin.user, tenant)
        .post(f"{INVITATIONS}{Invitation.objects.get(email='d@example.com').id}/resend/")
        .json()["token"]
    )
    assert owner_client.patch(f"{MEMBERS}{admin.id}/", {"role": Role.STAFF}, format="json").status_code == 200
    assert APIClient().get(public(token)).status_code == 404
