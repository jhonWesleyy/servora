"""Confirmação de e-mail e nova senha por link enviado ao endereço da conta (ADR 0007).

Os dois tokens são assinados (`django.core.signing`), sem tabela. O de confirmação
carrega o e-mail e vale 7 dias; o de nova senha embute o token do Django, que deixa
de valer quando a senha muda ou a pessoa entra, e expira em `PASSWORD_RESET_TIMEOUT`.
"""

from datetime import timedelta

from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core import signing

from emails.services import queue_email
from identity.models import User

CONFIRMATION_SALT = "identity.email-confirmation"
CONFIRMATION_LIFETIME = timedelta(days=7)
RESET_SALT = "identity.password-reset"


def first_name(user: User) -> str:
    return user.full_name.split()[0] if user.full_name.strip() else user.email.split("@")[0]


def send_email_confirmation(user: User) -> None:
    token = signing.dumps({"u": str(user.pk), "e": user.email}, salt=CONFIRMATION_SALT)
    queue_email(
        "identity.email_confirmation",
        to=user.email,
        subject="Confirme seu e-mail no AtendePro",
        template="email_confirmation",
        context={
            "first_name": first_name(user),
            "action_url": f"{settings.PUBLIC_APP_URL}/confirmar-email/{token}",
            "action_label": "Confirmar e-mail",
            "valid_days": CONFIRMATION_LIFETIME.days,
        },
    )


def user_from_confirmation(token: str) -> User | None:
    """A conta do link de confirmação, se o link for válido e o e-mail ainda for o mesmo."""
    try:
        data = signing.loads(token, salt=CONFIRMATION_SALT, max_age=CONFIRMATION_LIFETIME)
    except signing.BadSignature:
        return None
    return User.objects.filter(pk=data["u"], email=data["e"], is_active=True).first()


def send_password_reset(user: User) -> None:
    token = signing.dumps({"u": str(user.pk), "t": default_token_generator.make_token(user)}, salt=RESET_SALT)
    queue_email(
        "identity.password_reset",
        to=user.email,
        subject="Crie uma nova senha no AtendePro",
        template="password_reset",
        context={
            "first_name": first_name(user),
            "action_url": f"{settings.PUBLIC_APP_URL}/redefinir-senha/{token}",
            "action_label": "Criar nova senha",
            "valid_hours": settings.PASSWORD_RESET_TIMEOUT // 3600,
        },
        # Sai pelo `send_emails`: enviar na hora deixaria a resposta mais lenta só quando a
        # conta existe, e o tempo de resposta revelaria quem tem conta.
        deliver_now=False,
    )


def user_from_reset(token: str) -> User | None:
    """A conta do link de nova senha, se ele ainda valer (não expirou nem foi usado)."""
    try:
        data = signing.loads(token, salt=RESET_SALT, max_age=settings.PASSWORD_RESET_TIMEOUT)
    except signing.BadSignature:
        return None
    user = User.objects.filter(pk=data["u"], is_active=True).first()
    if user is None or not default_token_generator.check_token(user, data["t"]):
        return None
    return user
