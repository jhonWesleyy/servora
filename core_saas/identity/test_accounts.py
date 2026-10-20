"""Confirmação de e-mail e nova senha por link: o link prova que a pessoa recebeu o e-mail,
vale pouco tempo e não serve para descobrir quem tem conta."""

import re

import pytest
from django.conf import settings
from django.core.cache import cache
from rest_framework.test import APIClient

from audit.models import AuditLog
from emails.models import OutgoingEmail
from identity.models import User

pytestmark = pytest.mark.django_db

FORGOT = "/api/v1/auth/password/forgot/"
COOKIE = settings.JWT_REFRESH_COOKIE["key"]


def link_token(kind, path):
    body = OutgoingEmail.objects.filter(kind=kind).latest("created_at").body_text
    match = re.search(rf"/{path}/(\S+)", body)
    assert match is not None
    return match.group(1)


@pytest.fixture
def user():
    return User.objects.create_user("ana@example.com", "senha-antiga-1!", full_name="Ana Souza")


def test_forgot_password_answers_the_same_whether_or_not_the_account_exists(user):
    unknown = APIClient().post(FORGOT, {"email": "ninguem@example.com"}, format="json")
    known = APIClient().post(FORGOT, {"email": "ANA@example.com"}, format="json")
    assert unknown.status_code == known.status_code == 202
    assert unknown.json() == known.json()
    assert list(OutgoingEmail.objects.values_list("to", flat=True)) == ["ana@example.com"]
    # Anyone can ask for anyone's address: the log names the target, not an author.
    assert AuditLog.objects.get(action="auth.password_reset_requested").actor is None
    # A second request right away doesn't send another e-mail.
    assert APIClient().post(FORGOT, {"email": "ana@example.com"}, format="json").status_code == 202
    assert OutgoingEmail.objects.count() == 1


def test_reset_link_sets_a_new_password_once_and_ends_other_sessions(user):
    old_session = APIClient()
    assert (
        old_session.post("/api/v1/auth/login/", {"email": user.email, "password": "senha-antiga-1!"}).status_code == 200
    )
    APIClient().post(FORGOT, {"email": user.email}, format="json")
    token = link_token("identity.password_reset", "redefinir-senha")
    url = f"/api/v1/auth/password/reset/{token}/"

    client = APIClient()
    assert client.get(url).json() == {"email": "ana@example.com"}
    weak = client.post(url, {"password": "123"}, format="json")
    assert weak.status_code == 400 and "password" in weak.json()

    response = client.post(url, {"password": "nova-senha-forte!"}, format="json")
    assert response.status_code == 200 and response.cookies[COOKIE]["httponly"]
    user.refresh_from_db()
    assert user.check_password("nova-senha-forte!")
    assert old_session.post("/api/v1/auth/refresh/").status_code == 401
    # The link stops working once used.
    assert APIClient().get(url).status_code == 404
    assert AuditLog.objects.filter(action="auth.password_reset", actor=user).exists()


def test_reset_link_confirms_an_unconfirmed_address(user):
    User.objects.filter(pk=user.pk).update(email_confirmed=False)
    APIClient().post(FORGOT, {"email": user.email}, format="json")
    token = link_token("identity.password_reset", "redefinir-senha")
    APIClient().post(f"/api/v1/auth/password/reset/{token}/", {"password": "nova-senha-forte!"}, format="json")
    user.refresh_from_db()
    assert user.email_confirmed


def test_forged_or_foreign_tokens_are_refused(user, api_for):
    assert APIClient().get("/api/v1/auth/password/reset/qualquer-coisa/").status_code == 404
    assert api_for(user).post("/api/v1/auth/email/confirm/qualquer-coisa/").status_code == 404


def test_confirmation_link_and_resend(user, api_for):
    User.objects.filter(pk=user.pk).update(email_confirmed=False)
    user.refresh_from_db()
    client = api_for(user)
    assert client.get("/api/v1/me/").json()["email_confirmed"] is False

    assert client.post("/api/v1/me/email-confirmation/").status_code == 202
    assert client.post("/api/v1/me/email-confirmation/").status_code == 202
    assert OutgoingEmail.objects.filter(kind="identity.email_confirmation").count() == 1  # not twice in a row

    token = link_token("identity.email_confirmation", "confirmar-email")
    url = f"/api/v1/auth/email/confirm/{token}/"
    # Confirming needs the account's own session, not just the link.
    assert APIClient().post(url).status_code == 401
    stranger = User.objects.create_user("outro@example.com", "s3nha-forte!")
    assert api_for(stranger).post(url).status_code == 403
    response = client.post(url)
    assert response.status_code == 200 and response.json() == {"email": "ana@example.com"}
    user.refresh_from_db()
    assert user.email_confirmed
    assert AuditLog.objects.filter(action="auth.email_confirmed", actor=user, changes={"via": "link"}).exists()
    assert client.post("/api/v1/me/email-confirmation/").status_code == 204


def test_a_confirmation_link_dies_with_an_address_change(user):
    User.objects.filter(pk=user.pk).update(email_confirmed=False)
    user.refresh_from_db()
    api = APIClient()
    api.force_authenticate(user)
    api.post("/api/v1/me/email-confirmation/")
    token = link_token("identity.email_confirmation", "confirmar-email")
    User.objects.filter(pk=user.pk).update(email="outra@example.com")
    assert api.post(f"/api/v1/auth/email/confirm/{token}/").status_code == 404


def test_the_address_owner_never_confirms_an_account_someone_else_created(user, api_for):
    # The inviter copied the link and created Ana's account with their own password (unconfirmed).
    User.objects.filter(pk=user.pk).update(email_confirmed=False)
    user.refresh_from_db()
    api_for(user).post("/api/v1/me/email-confirmation/")
    token = link_token("identity.email_confirmation", "confirmar-email")

    # Ana opens the e-mail without knowing the password: the link alone confirms nothing.
    assert APIClient().post(f"/api/v1/auth/email/confirm/{token}/").status_code == 401
    user.refresh_from_db()
    assert user.email_confirmed is False

    # Her way in is forgot-password: a password only she knows, a confirmed account, the creator locked out.
    cache.clear()
    APIClient().post(FORGOT, {"email": user.email}, format="json")
    reset = link_token("identity.password_reset", "redefinir-senha")
    APIClient().post(f"/api/v1/auth/password/reset/{reset}/", {"password": "senha-so-da-ana!"}, format="json")
    user.refresh_from_db()
    assert user.email_confirmed and not user.check_password("senha-antiga-1!")
