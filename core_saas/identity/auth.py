"""JWT login for the SPA.

The refresh token never reaches JavaScript: it lives in an httpOnly cookie
scoped to `/api/v1/auth/`. The SPA keeps the access token in memory and calls
`refresh/` on page load and whenever the access token expires.

These views skip DRF authentication on purpose, so no CSRF check applies;
the cookie's SameSite attribute keeps it off cross-site requests.
"""

from django.conf import settings
from rest_framework import status
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken

from audit.services import record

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
        except (TokenError, AuthenticationFailed):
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
