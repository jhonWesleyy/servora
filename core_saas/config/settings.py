"""Configurações do Django do AtendePro Core SaaS.

Tudo que muda por ambiente vem de variáveis de ambiente (ou de um `.env` local,
ver `.env.example`).
"""

from datetime import timedelta
from pathlib import Path

import environ
from corsheaders.defaults import default_headers as default_cors_headers

BASE_DIR = Path(__file__).resolve().parent.parent

env = environ.Env(
    DJANGO_DEBUG=(bool, False),
    DJANGO_ALLOWED_HOSTS=(list, []),
    DJANGO_CSRF_TRUSTED_ORIGINS=(list, []),
    DJANGO_CORS_ALLOWED_ORIGINS=(list, []),
)
environ.Env.read_env(BASE_DIR / ".env")

SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = env("DJANGO_DEBUG")
ALLOWED_HOSTS = env("DJANGO_ALLOWED_HOSTS")
CSRF_TRUSTED_ORIGINS = env("DJANGO_CSRF_TRUSTED_ORIGINS")
# Segredo compartilhado com os outros serviços do AtendePro para chamar /internal/v1/ (ver integrations/internal.py).
INTERNAL_SERVICE_TOKEN = env("INTERNAL_SERVICE_TOKEN")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "common",
    "tenants",
    "identity",
    "permissions",
    "audit",
    "crm",
    "scheduling",
    "quotes",
    "work_orders",
    "integrations",
    "conversations",
    "emails",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {"default": env.db("DATABASE_URL")}
DATABASES["default"]["ATOMIC_REQUESTS"] = True

# Redis guarda cache e contadores de throttle compartilhados entre processos.
# Sem REDIS_URL (ex.: um teste rápido), cai no cache em memória de cada processo.
REDIS_URL = env.str("REDIS_URL", default="")
CACHES = {
    "default": (
        {"BACKEND": "django.core.cache.backends.redis.RedisCache", "LOCATION": REDIS_URL, "KEY_PREFIX": "core"}
        if REDIS_URL
        else {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}
    )
}

# Serviço de Mensagens (conversas do chat interno), acessado pela API interna dele.
MESSAGING_API_URL = env.str("MESSAGING_API_URL", default="http://localhost:8001").rstrip("/")
MESSAGING_TIMEOUT_SECONDS = env.float("MESSAGING_TIMEOUT_SECONDS", default=5.0)

# Endereço público do painel: monta os links enviados a clientes (ex.: confirmação de horário).
PUBLIC_APP_URL = env.str("PUBLIC_APP_URL", default="http://localhost:5173").rstrip("/")

# E-mail (ADR 0007): sem configuração, cai no console (aparece no log do runserver). Em
# produção, use o SMTP do provedor: EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend.
EMAIL_BACKEND = env.str("EMAIL_BACKEND", default="django.core.mail.backends.console.EmailBackend")
EMAIL_HOST = env.str("EMAIL_HOST", default="localhost")
EMAIL_PORT = env.int("EMAIL_PORT", default=587)
EMAIL_HOST_USER = env.str("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = env.str("EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = env.bool("EMAIL_USE_TLS", default=True)
# O envio acontece logo após o commit, dentro da requisição: um provedor lento não pode segurá-la muito.
EMAIL_TIMEOUT = env.int("EMAIL_TIMEOUT", default=10)
DEFAULT_FROM_EMAIL = env.str("DEFAULT_FROM_EMAIL", default="AtendePro <nao-responda@atendepro.local>")

AUTH_USER_MODEL = "identity.User"
# Link de nova senha: curto, e deixa de valer quando a senha muda ou a pessoa entra.
PASSWORD_RESET_TIMEOUT = 60 * 60 * 2

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "pt-br"
TIME_ZONE = "America/Sao_Paulo"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = env.bool("DJANGO_SECURE_SSL_REDIRECT", default=True)
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    # Só aumente quando o HTTPS estiver confirmado em todos os subdomínios: o navegador guarda isso.
    SECURE_HSTS_SECONDS = env.int("DJANGO_SECURE_HSTS_SECONDS", default=0)

REST_FRAMEWORK = {
    # JWT para o SPA; sessão só para usar a API navegável durante o desenvolvimento.
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
        *(["rest_framework.authentication.SessionAuthentication"] if DEBUG else []),
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_PAGINATION_CLASS": "common.pagination.Pagination",
    "PAGE_SIZE": 50,
    "EXCEPTION_HANDLER": "common.exceptions.exception_handler",
    "DEFAULT_THROTTLE_RATES": {
        "auth_login": env.str("DJANGO_THROTTLE_LOGIN", default="10/min"),
        "auth_refresh": env.str("DJANGO_THROTTLE_REFRESH", default="30/min"),
        "auth_invitation": env.str("DJANGO_THROTTLE_INVITATION", default="20/min"),
        "auth_password": env.str("DJANGO_THROTTLE_PASSWORD", default="5/min"),
        "auth_email": env.str("DJANGO_THROTTLE_EMAIL", default="20/min"),
        # Convites criados ou reenviados por pessoa (cada um manda um e-mail).
        "invitations": env.str("DJANGO_THROTTLE_INVITATIONS", default="30/hour"),
        "public_confirmation": env.str("DJANGO_THROTTLE_PUBLIC_CONFIRMATION", default="30/min"),
        "public_quote": env.str("DJANGO_THROTTLE_PUBLIC_QUOTE", default="30/min"),
    },
}

# Access token: vida curta, fica em memória no SPA, vai em `Authorization: Bearer`.
# Refresh token: só num cookie httpOnly (ver identity/auth.py), trocado a cada uso
# e invalidado ao sair.
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=env.int("JWT_ACCESS_MINUTES", default=15)),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=env.int("JWT_REFRESH_DAYS", default=7)),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
}
JWT_REFRESH_COOKIE = {
    "key": "atendepro_refresh",
    "path": "/api/v1/auth/",
    "httponly": True,
    "secure": not DEBUG,
    "samesite": env.str("JWT_REFRESH_COOKIE_SAMESITE", default="Lax"),
}

CORS_ALLOWED_ORIGINS = env("DJANGO_CORS_ALLOWED_ORIGINS")
CORS_ALLOW_CREDENTIALS = True  # o cookie de refresh
CORS_ALLOW_HEADERS = [*default_cors_headers, "x-tenant-id"]
