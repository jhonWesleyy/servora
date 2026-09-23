import pytest
from django.conf import settings
from django.test import override_settings
from rest_framework.test import APIClient

from audit.models import AuditLog
from identity.models import User

pytestmark = pytest.mark.django_db

LOGIN = "/api/v1/auth/login/"
REFRESH = "/api/v1/auth/refresh/"
LOGOUT = "/api/v1/auth/logout/"
COOKIE = settings.JWT_REFRESH_COOKIE["key"]
PASSWORD = "s3nha-forte!"


@pytest.fixture
def user():
    return User.objects.create_user("ana@example.com", PASSWORD)


@pytest.fixture
def client():
    return APIClient()


def login(client, email="ana@example.com", password=PASSWORD):
    return client.post(LOGIN, {"email": email, "password": password}, format="json")


def test_login_returns_access_and_sets_httponly_refresh_cookie(client, user):
    response = login(client)

    assert response.status_code == 200
    assert set(response.json()) == {"access"}
    cookie = response.cookies[COOKIE]
    assert cookie["httponly"]
    assert cookie["path"] == "/api/v1/auth/"
    assert cookie["samesite"] == "Lax"

    client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.json()['access']}")
    assert client.get("/api/v1/me/").json()["email"] == "ana@example.com"

    user.refresh_from_db()
    assert user.last_login is not None
    assert AuditLog.objects.filter(action="auth.login", actor=user).exists()


def test_wrong_password_is_401_and_audited(client, user):
    response = login(client, password="errada")
    assert response.status_code == 401
    assert COOKIE not in response.cookies
    log = AuditLog.objects.get(action="auth.login_failed")
    assert log.changes == {"email": "ana@example.com"}


def test_inactive_user_cannot_login(client, user):
    user.is_active = False
    user.save()
    assert login(client).status_code == 401


def test_refresh_rotates_cookie_and_old_token_is_rejected(client, user):
    login(client)
    old_refresh = client.cookies[COOKIE].value

    response = client.post(REFRESH)
    assert response.status_code == 200
    assert "access" in response.json()
    new_refresh = response.cookies[COOKIE].value
    assert new_refresh != old_refresh

    client.cookies[COOKIE] = old_refresh
    response = client.post(REFRESH)
    assert response.status_code == 401
    assert response.cookies[COOKIE].value == ""  # cleared


def test_refresh_without_cookie_is_401(client):
    assert client.post(REFRESH).status_code == 401


def test_refresh_fails_once_user_is_deactivated(client, user):
    login(client)
    user.is_active = False
    user.save()
    assert client.post(REFRESH).status_code == 401


def test_logout_blacklists_refresh_token(client, user):
    login(client)
    refresh = client.cookies[COOKIE].value

    response = client.post(LOGOUT)
    assert response.status_code == 204
    assert response.cookies[COOKIE].value == ""

    client.cookies[COOKIE] = refresh
    assert client.post(REFRESH).status_code == 401


def test_logout_without_session_is_harmless(client):
    assert client.post(LOGOUT).status_code == 204


def test_api_requires_bearer_token(client):
    response = client.get("/api/v1/me/")
    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"].startswith("Bearer")
    client.credentials(HTTP_AUTHORIZATION="Bearer invalido")
    assert client.get("/api/v1/me/").status_code == 401


def test_login_is_throttled(client, user):
    rate = int(settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["auth_login"].split("/")[0])
    for _ in range(rate):
        assert login(client, password="errada").status_code == 401
    assert login(client).status_code == 429


@override_settings(CORS_ALLOWED_ORIGINS=["http://localhost:5173"])
def test_cors_preflight_allows_spa_with_credentials_and_tenant_header(client):
    response = client.options(
        "/api/v1/tenant/",
        HTTP_ORIGIN="http://localhost:5173",
        HTTP_ACCESS_CONTROL_REQUEST_METHOD="GET",
        HTTP_ACCESS_CONTROL_REQUEST_HEADERS="authorization, x-tenant-id",
    )
    assert response.headers["Access-Control-Allow-Origin"] == "http://localhost:5173"
    assert response.headers["Access-Control-Allow-Credentials"] == "true"
    assert "x-tenant-id" in response.headers["Access-Control-Allow-Headers"]
