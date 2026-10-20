"""Fila de e-mails: sai logo após o commit, tenta de novo quando o provedor falha e não
guarda links depois que o e-mail sai (ou desiste de sair)."""

from datetime import timedelta

import pytest
from django.core.management import call_command
from django.db import OperationalError
from django.utils import timezone

from emails.models import OutgoingEmail
from emails.services import RETENTION, RETRY_DELAYS, deliver, deliver_due, purge_old, queue_email

pytestmark = pytest.mark.django_db


def queue(**overrides):
    return queue_email(
        "identity.email_confirmation",
        to="ana@example.com",
        subject="Confirme seu e-mail",
        template="email_confirmation",
        context={
            "first_name": "Ana",
            "action_url": "https://app/confirmar-email/abc",
            "action_label": "Confirmar",
            "valid_days": 7,
        },
        **overrides,
    )


def test_sends_right_after_commit_and_forgets_the_body(mailoutbox, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        email = queue()
    assert len(mailoutbox) == 1
    sent = mailoutbox[0]
    assert sent.to == ["ana@example.com"] and "https://app/confirmar-email/abc" in sent.body
    assert "https://app/confirmar-email/abc" in sent.alternatives[0][0]
    email.refresh_from_db()
    assert email.status == OutgoingEmail.Status.SENT and email.sent_at and email.attempts == 1
    assert email.body_text == email.body_html == ""


def test_queued_without_immediate_delivery_waits_for_the_command(mailoutbox, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        queue(deliver_now=False)
    assert mailoutbox == []
    call_command("send_emails")
    assert len(mailoutbox) == 1


def test_provider_failures_retry_with_backoff_then_give_up(monkeypatch, mailoutbox):
    def broken(self, fail_silently=False):
        raise OSError("conexão recusada")

    monkeypatch.setattr("django.core.mail.EmailMultiAlternatives.send", broken)
    email = queue()
    assert deliver(email.pk) == OutgoingEmail.Status.QUEUED
    email.refresh_from_db()
    assert email.last_error == "OSError: conexão recusada" and email.body_text
    assert email.next_attempt_at > timezone.now() + RETRY_DELAYS[0] - timedelta(seconds=5)
    assert deliver(email.pk) is None  # not due yet

    for _ in RETRY_DELAYS:
        OutgoingEmail.objects.filter(pk=email.pk).update(next_attempt_at=timezone.now())
        deliver_due()
    email.refresh_from_db()
    assert email.status == OutgoingEmail.Status.FAILED and email.attempts == len(RETRY_DELAYS) + 1
    assert email.body_text == ""
    assert mailoutbox == []


def test_deliver_due_only_takes_what_is_due(mailoutbox):
    later = queue()
    OutgoingEmail.objects.filter(pk=later.pk).update(next_attempt_at=timezone.now() + timedelta(hours=1))
    queue()
    assert deliver_due() == {"sent": 1, "retrying": 0, "failed": 0}
    assert len(mailoutbox) == 1


def test_the_loop_survives_a_failed_round(monkeypatch, mailoutbox):
    # First round: the database drops. The second must still send what is queued.
    real_deliver_due = deliver_due
    rounds = []

    def flaky_deliver_due():
        rounds.append(1)
        if len(rounds) == 1:
            raise OperationalError("server closed the connection unexpectedly")
        return real_deliver_due()

    class Stop(Exception):
        pass

    def sleep(seconds):
        if len(rounds) == 2:
            raise Stop

    monkeypatch.setattr("emails.management.commands.send_emails.deliver_due", flaky_deliver_due)
    monkeypatch.setattr("emails.management.commands.send_emails.time.sleep", sleep)
    # Inside the test transaction, resetting the connection would undo the test's own rows.
    monkeypatch.setattr("emails.management.commands.send_emails.close_old_connections", lambda: None)
    queue(deliver_now=False)
    with pytest.raises(Stop):
        call_command("send_emails", "--loop", "--interval", "0")
    assert len(rounds) == 2 and len(mailoutbox) == 1


def test_old_resolved_emails_leave_the_queue(mailoutbox):
    sent, failed, waiting, recent = queue(), queue(), queue(), queue()
    OutgoingEmail.objects.filter(pk__in=[sent.pk, recent.pk]).update(status=OutgoingEmail.Status.SENT)
    OutgoingEmail.objects.filter(pk=failed.pk).update(status=OutgoingEmail.Status.FAILED)
    old = timezone.now() - RETENTION - timedelta(days=1)
    OutgoingEmail.objects.filter(pk__in=[sent.pk, failed.pk, waiting.pk]).update(updated_at=old)
    assert purge_old() == 2
    # A still-queued e-mail is never purged, however old.
    assert set(OutgoingEmail.objects.values_list("pk", flat=True)) == {waiting.pk, recent.pk}
