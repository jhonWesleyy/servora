"""JWT login for the SPA.

The refresh token never reaches JavaScript: it lives in an httpOnly cookie
scoped to `/api/v1/auth/`. The SPA keeps the access token in memory and calls
`refresh/` on page load and whenever the access token expires.

These views skip DRF authentication on purpose, so no CSRF check applies;
the cookie's SameSite attribute keeps it off cross-site requests.
"""

from django.conf import settings
from django.contrib.auth.models import update_last_login
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import status
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from audit.services import record
from identity.invitations import accept_invitation, find_open_invitation
from identity.models import User

COOKIE = settings.JWT_REFRESH_COOKIE
INVALID_SESSION = {"detail": "Sessão expirada. Faça login novamente."}


def set_refresh_cookie(response, token):
    response.set_cookie(
        value=str(token),
        max_age=int(settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].total_seconds()),
        **COOKIE,
    )


def clear_refresh_cookie(response):
    response.delete_cookie(COOKIE["key"], path=COOKIE["path"], samesite=COOKIE["samesite"])


class AuthView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]


class LoginView(AuthView):
    """`{"email", "password"}` → `{"access"}` + refresh cookie."""

    throttle_scope = "auth_login"

    def post(self, request):
        serializer = TokenObtainPairSerializer(data=request.data, context={"request": request})
        try:
            serializer.is_valid(raise_exception=True)
        except AuthenticationFailed:
            # Returned, not raised: raising would roll back the audit row (ATOMIC_REQUESTS).
            record("auth.login_failed", changes={"email": str(request.data.get("email", ""))[:254]}, request=request)
            return Response({"detail": "E-mail ou senha inválidos."}, status=status.HTTP_401_UNAUTHORIZED)

        record("auth.login", actor=serializer.user, request=request)
        response = Response({"access": serializer.validated_data["access"]})
        set_refresh_cookie(response, serializer.validated_data["refresh"])
        return response


class RefreshView(AuthView):
    """Refresh cookie → `{"access"}` + rotated refresh cookie."""

    throttle_scope = "auth_refresh"

    def post(self, request):
        token = request.COOKIES.get(COOKIE["key"])
        if not token:
            return Response(INVALID_SESSION, status=status.HTTP_401_UNAUTHORIZED)
        serializer = TokenRefreshSerializer(data={"refresh": token})
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError, AuthenticationFailed:
            # Expired, blacklisted (already rotated) or the user was deactivated.
            response = Response(INVALID_SESSION, status=status.HTTP_401_UNAUTHORIZED)
            clear_refresh_cookie(response)
            return response

        response = Response({"access": serializer.validated_data["access"]})
        set_refresh_cookie(response, serializer.validated_data["refresh"])
        return response


class LogoutView(AuthView):
    """Blacklists the refresh token and clears the cookie. Always 204."""

    def post(self, request):
        token = request.COOKIES.get(COOKIE["key"])
        if token:
            try:
                RefreshToken(token).blacklist()
            except TokenError:
                pass
        response = Response(status=status.HTTP_204_NO_CONTENT)
        clear_refresh_cookie(response)
        return response


INVALID_INVITATION = {"detail": "Convite inválido ou expirado. Peça um novo a quem convidou você."}


def end_all_sessions(user):
    """Blacklist every refresh token of `user` (access tokens die within 15 minutes)."""
    for token in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=token)


def start_session(user, **extra):
    """Log `user` in as LoginView does: access token in the body, refresh token in the cookie."""
    update_last_login(User, user)
    refresh = RefreshToken.for_user(user)
    response = Response({"access": str(refresh.access_token), **extra})
    set_refresh_cookie(response, refresh)
    return response


class InvitationView(AuthView):
    """Public preview of an invite: which company, which role, and whether the e-mail
    already has an account (then accepting asks for that password instead of a new one)."""

    throttle_scope = "auth_invitation"

    def get(self, request, token):
        invitation = find_open_invitation(token)
        if invitation is None:
            return Response(INVALID_INVITATION, status=status.HTTP_404_NOT_FOUND)
        return Response(
            {
                "tenant_name": invitation.tenant.name,
                "email": invitation.email,
                "role": invitation.role,
                # An unconfirmed account is treated as new: accepting sets its password.
                "has_account": User.objects.filter(email__iexact=invitation.email, email_confirmed=True).exists(),
                "expires_at": invitation.expires_at,
            }
        )


class AcceptInvitationView(AuthView):
    """New account: `{"full_name", "password"}`; existing account: `{"password"}` (their
    current one, proving it's them). Joins the tenant and logs in like `login/`.

    An existing but unconfirmed account (created from another invite link) is handled like a
    new one: the password is replaced, its sessions are ended and every membership it had is
    deactivated, so it restarts with only this company. Whoever held the account loses it, and
    the new holder never inherits access to other companies' data (ADR 0004)."""

    throttle_scope = "auth_invitation"

    def post(self, request, token):
        invitation = find_open_invitation(token)
        if invitation is None:
            return Response(INVALID_INVITATION, status=status.HTTP_404_NOT_FOUND)
        password = str(request.data.get("password", ""))
        user = User.objects.filter(email__iexact=invitation.email).first()

        if user is not None and user.email_confirmed:
            if not user.is_active or not user.check_password(password):
                # Returned, not raised, so the audit row survives (ATOMIC_REQUESTS).
                record(
                    "auth.invitation_failed",
                    tenant=invitation.tenant,
                    changes={"email": invitation.email},
                    request=request,
                )
                return Response(
                    {"password": ["Senha incorreta. Use a senha com que você já entra no AtendePro."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            full_name = str(request.data.get("full_name", "")).strip()[:150]
            errors = {}
            if len(full_name) < 2:
                errors["full_name"] = ["Informe seu nome."]
            try:
                validate_password(password, User(email=invitation.email, full_name=full_name))
            except DjangoValidationError as exc:
                errors["password"] = exc.messages
            if errors:
                return Response(errors, status=status.HTTP_400_BAD_REQUEST)
            if user is None:
                user = User.objects.create_user(invitation.email, password, full_name=full_name, email_confirmed=False)
            elif not user.is_active:
                return Response(INVALID_INVITATION, status=status.HTTP_404_NOT_FOUND)
            else:
                user.set_password(password)
                user.full_name = full_name
                user.save(update_fields=["password", "full_name"])
                end_all_sessions(user)
                # Each company that loses this login sees it in its own audit log.
                for membership in user.memberships.filter(is_active=True).select_related("tenant"):
                    membership.is_active = False
                    membership.save(update_fields=["is_active", "updated_at"])
                    record(
                        "auth.unconfirmed_account_reclaimed",
                        tenant=membership.tenant,
                        target=membership,
                        changes={"is_active": [True, False], "by_invitation_of": str(invitation.tenant.id)},
                        request=request,
                    )
                record(
                    "auth.unconfirmed_account_reclaimed",
                    tenant=invitation.tenant,
                    actor=user,
                    target=user,
                    request=request,
                )

        membership = accept_invitation(invitation, user)
        record(
            "identity.invitation_accepted",
            tenant=invitation.tenant,
            actor=user,
            target=membership,
            changes={"role": membership.role},
            request=request,
        )
        return start_session(user, tenant_id=str(invitation.tenant.id))
