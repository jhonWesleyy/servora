"""Fila de saída de e-mails do Core (ADR 0007).

`queue_email` grava o e-mail e agenda o envio para logo depois do commit. Se o
provedor falhar, o comando `send_emails` (rodando com `--loop`) tenta de novo com
espera crescente, até desistir. Só este módulo fala com o backend de e-mail do Django.
"""

import logging
from datetime import timedelta

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.db import transaction
from django.template.loader import render_to_string
from django.utils import timezone

from emails.models import OutgoingEmail

logger = logging.getLogger(__name__)

# Espera antes de cada nova tentativa; acabou a lista, o e-mail fica como não enviado.
RETRY_DELAYS = [timedelta(minutes=1), timedelta(minutes=5), timedelta(minutes=30), timedelta(hours=2)]
# Depois disso, e-mails enviados ou não enviados saem da fila: o destinatário é dado pessoal (LGPD).
RETENTION = timedelta(days=90)


def queue_email(
    kind: str, *, to: str, subject: str, template: str, context: dict, tenant=None, deliver_now: bool = True
) -> OutgoingEmail:
    """Renderiza `emails/<template>.txt` e `.html` e põe o e-mail na fila.

    Precisa rodar dentro da transação da ação: se ela for desfeita, o e-mail some junto.
    `deliver_now=False` deixa o envio para o `send_emails`, quando a demora da resposta
    não pode denunciar nada (ex.: "esqueci a senha" não revela se o e-mail tem conta).
    """
    context = {"subject": subject, "app_url": settings.PUBLIC_APP_URL, **context}
    email = OutgoingEmail.objects.create(
        kind=kind,
        to=to,
        subject=subject,
        body_text=render_to_string(f"emails/{template}.txt", context),
        body_html=render_to_string(f"emails/{template}.html", context),
        tenant=tenant,
    )
    if deliver_now:
        # `robust`: uma falha aqui não pode derrubar a resposta de uma ação que já foi gravada.
        transaction.on_commit(lambda: deliver(email.pk), robust=True)
    return email


def deliver(email_id) -> str | None:
    """Tenta enviar um e-mail da fila, se ele estiver na vez. Devolve o novo status (ou None se
    não era a vez ou outro processo já o pegou)."""
    with transaction.atomic():
        email = (
            OutgoingEmail.objects.select_for_update(skip_locked=True)
            .filter(pk=email_id, status=OutgoingEmail.Status.QUEUED, next_attempt_at__lte=timezone.now())
            .first()
        )
        if email is None:
            return None
        email.attempts += 1
        try:
            message = EmailMultiAlternatives(email.subject, email.body_text, settings.DEFAULT_FROM_EMAIL, [email.to])
            message.attach_alternative(email.body_html, "text/html")
            message.send()
        except Exception as exc:  # SMTP, rede, TLS: qualquer falha do provedor vira nova tentativa.
            logger.warning("Falha ao enviar e-mail %s (tentativa %s): %s", email.pk, email.attempts, exc)
            email.last_error = f"{type(exc).__name__}: {exc}"[:500]
            if email.attempts > len(RETRY_DELAYS):
                email.status = OutgoingEmail.Status.FAILED
                _forget_body(email)
            else:
                email.next_attempt_at = timezone.now() + RETRY_DELAYS[email.attempts - 1]
        else:
            email.status = OutgoingEmail.Status.SENT
            email.sent_at = timezone.now()
            email.last_error = ""
            _forget_body(email)
        email.save()
        return email.status


def deliver_due(limit: int = 50) -> dict[str, int]:
    """Envia os e-mails da fila que já estão na vez (usado pelo comando `send_emails`)."""
    due = OutgoingEmail.objects.filter(
        status=OutgoingEmail.Status.QUEUED, next_attempt_at__lte=timezone.now()
    ).order_by("next_attempt_at")
    counts = {"sent": 0, "retrying": 0, "failed": 0}
    for email_id in list(due.values_list("pk", flat=True)[:limit]):
        status = deliver(email_id)
        if status == OutgoingEmail.Status.SENT:
            counts["sent"] += 1
        elif status == OutgoingEmail.Status.QUEUED:
            counts["retrying"] += 1
        elif status == OutgoingEmail.Status.FAILED:
            counts["failed"] += 1
    return counts


def purge_old() -> int:
    """Apaga da fila os e-mails resolvidos há mais de `RETENTION`. Devolve quantos saíram."""
    done = [OutgoingEmail.Status.SENT, OutgoingEmail.Status.FAILED]
    deleted, _ = OutgoingEmail.objects.filter(status__in=done, updated_at__lt=timezone.now() - RETENTION).delete()
    return deleted


def _forget_body(email: OutgoingEmail) -> None:
    # Os links de convite e de senha não ficam guardados depois que deixam de ser úteis.
    email.body_text = ""
    email.body_html = ""
