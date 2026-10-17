"""Login JWT para o SPA.

O refresh token nunca chega ao JavaScript: fica num cookie httpOnly restrito a
`/api/v1/auth/`. O SPA guarda o access token em memória e chama `refresh/` ao
abrir a página e sempre que o access token expira.

Estas views pulam a autenticação do DRF de propósito, então não há checagem de
CSRF; o atributo SameSite do cookie o mantém fora de requisições de outros sites.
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
    """`{"email", "password"}` → `{"access"}` + cookie de refresh."""

    throttle_scope = "auth_login"

    def post(self, request):
        serializer = TokenObtainPairSerializer(data=request.data, context={"request": request})
        try:
            serializer.is_valid(raise_exception=True)
        except AuthenticationFailed:
            # Devolvido, não lançado: lançar desfaria o registro de auditoria (ATOMIC_REQUESTS).
            record("auth.login_failed", changes={"email": str(request.data.get("email", ""))[:254]}, request=request)
            return Response({"detail": "E-mail ou senha inválidos."}, status=status.HTTP_401_UNAUTHORIZED)

        record("auth.login", actor=serializer.user, request=request)
        response = Response({"access": serializer.validated_data["access"]})
        set_refresh_cookie(response, serializer.validated_data["refresh"])
        return response


class RefreshView(AuthView):
    """Cookie de refresh → `{"access"}` + cookie de refresh novo (rotação)."""

    throttle_scope = "auth_refresh"

    def post(self, request):
        token = request.COOKIES.get(COOKIE["key"])
        if not token:
            return Response(INVALID_SESSION, status=status.HTTP_401_UNAUTHORIZED)
        serializer = TokenRefreshSerializer(data={"refresh": token})
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError, AuthenticationFailed:
            # Expirado, invalidado (já trocado) ou o usuário foi desativado.
            response = Response(INVALID_SESSION, status=status.HTTP_401_UNAUTHORIZED)
            clear_refresh_cookie(response)
            return response

        response = Response({"access": serializer.validated_data["access"]})
        set_refresh_cookie(response, serializer.validated_data["refresh"])
        return response


class LogoutView(AuthView):
    """Invalida o refresh token e apaga o cookie. Responde sempre 204."""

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
    """Invalida todos os refresh tokens de `user` (os access tokens expiram em até 15 minutos)."""
    for token in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=token)


def start_session(user, **extra):
    """Inicia a sessão de `user` como o LoginView: access token no corpo, refresh token no cookie."""
    update_last_login(User, user)
    refresh = RefreshToken.for_user(user)
    response = Response({"access": str(refresh.access_token), **extra})
    set_refresh_cookie(response, refresh)
    return response


class InvitationView(AuthView):
    """Prévia pública do convite: qual empresa, qual papel e se o e-mail já tem conta
    (nesse caso o aceite pede a senha dela, em vez de criar uma nova)."""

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
                # Conta não confirmada é tratada como nova: o aceite define a senha dela.
                "has_account": User.objects.filter(email__iexact=invitation.email, email_confirmed=True).exists(),
                "expires_at": invitation.expires_at,
            }
        )


class AcceptInvitationView(AuthView):
    """Conta nova: `{"full_name", "password"}`; conta existente: `{"password"}` (a senha atual,
    provando que é a pessoa). Entra na empresa e inicia a sessão como o `login/`.

    Uma conta existente mas não confirmada (criada por outro link de convite) é tratada como
    nova: a senha é trocada, as sessões são encerradas e todos os vínculos são desativados, e
    ela recomeça só com esta empresa. Quem tinha a conta a perde, e quem a recupera nunca
    herda acesso a dados de outras empresas (ADR 0004)."""

    throttle_scope = "auth_invitation"

    def post(self, request, token):
        invitation = find_open_invitation(token)
        if invitation is None:
            return Response(INVALID_INVITATION, status=status.HTTP_404_NOT_FOUND)
        password = str(request.data.get("password", ""))
        user = User.objects.filter(email__iexact=invitation.email).first()

        if user is not None and user.email_confirmed:
            if not user.is_active or not user.check_password(password):
                # Devolvido, não lançado, para o registro de auditoria sobreviver (ATOMIC_REQUESTS).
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
                # Cada empresa que perde este login vê isso na própria auditoria.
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
