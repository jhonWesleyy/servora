"""Convites da equipe e as regras de quem pode alterar o acesso de quem.

O convite sai por e-mail para o endereço convidado, e quem convida também pode copiar o
link e mandar pelo WhatsApp. Ter o link é o que prova o convite: por isso o token é
longo, de uso único e de vida curta (ADR 0004). Só o link do e-mail leva a "prova de
e-mail" (assinada), que mostra que quem aceita recebeu a mensagem e confirma o
endereço da conta (ADR 0007).
"""

import hashlib
import secrets
from datetime import timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core import signing
from django.core.exceptions import ValidationError
from django.db import models, transaction
from django.utils import timezone

from emails.services import queue_email
from identity.models import Invitation, Membership
from permissions.roles import Role, role_has_permission

INVITATION_LIFETIME = timedelta(days=7)
INVALID = "Este convite não é mais válido. Peça um novo a quem convidou você."
EMAIL_PROOF_SALT = "identity.invitation-email"


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def email_proof(invitation: Invitation) -> str:
    """Assinatura que só viaja no link do e-mail: quem convida nunca a vê."""
    return signing.dumps(str(invitation.pk), salt=EMAIL_PROOF_SALT)


def has_email_proof(invitation: Invitation, proof) -> bool:
    try:
        return signing.loads(str(proof or ""), salt=EMAIL_PROOF_SALT) == str(invitation.pk)
    except signing.BadSignature:
        return False


def send_invitation_email(invitation: Invitation, token: str) -> None:
    inviter = invitation.invited_by
    tenant = invitation.tenant
    expires_on = timezone.localtime(invitation.expires_at, ZoneInfo(tenant.timezone))
    queue_email(
        "identity.invitation",
        to=invitation.email,
        subject=f"Convite para a equipe de {tenant.name}",
        template="invitation",
        context={
            "inviter_name": (inviter.full_name or inviter.email) if inviter else tenant.name,
            "tenant_name": tenant.name,
            "role_label": Role(invitation.role).label,
            "expires_on": expires_on.strftime("%d/%m/%Y"),
            "action_url": f"{settings.PUBLIC_APP_URL}/convite/{token}?e={email_proof(invitation)}",
            "action_label": "Aceitar convite",
        },
        tenant=tenant,
    )


def check_can_assign(actor: Membership, role: str) -> None:
    """Só proprietários dão ou tiram o papel de proprietário."""
    if role == Role.OWNER and actor.role != Role.OWNER:
        raise ValidationError({"role": "Só o proprietário pode convidar ou promover outro proprietário."})


def check_can_manage(actor: Membership, target: Membership) -> None:
    """Ninguém altera o próprio acesso (sem se trancar para fora, e sempre resta um
    proprietário: quem faz a mudança mantém o papel). Proprietários só são geridos por proprietários."""
    if target.pk == actor.pk:
        raise ValidationError("Você não pode alterar o seu próprio acesso. Peça a outro proprietário.")
    if target.role == Role.OWNER and actor.role != Role.OWNER:
        raise ValidationError("Só o proprietário pode alterar o acesso de outro proprietário.")


@transaction.atomic
def create_invitation(*, actor: Membership, email: str, role: str) -> tuple[Invitation, str]:
    """Novo convite (substitui qualquer um em aberto para o mesmo e-mail) e o e-mail para a
    pessoa convidada. Devolve o convite e o token puro."""
    email = email.strip().lower()
    check_can_assign(actor, role)
    tenant = actor.tenant
    existing = Membership.objects.filter(tenant=tenant, user__email__iexact=email).first()
    if existing is not None:
        if existing.is_active:
            raise ValidationError({"email": "Esta pessoa já faz parte da equipe."})
        # Aceitar reativa este vínculo com o papel do convite, então valem as mesmas regras de
        # editá-lo (um administrador não traz de volta um ex-proprietário com outro papel).
        check_can_manage(actor, existing)
    Invitation.objects.filter(tenant=tenant, email=email, accepted_at=None, revoked_at=None).update(
        revoked_at=timezone.now()
    )
    token = secrets.token_urlsafe(32)
    invitation = Invitation.objects.create(
        tenant=tenant,
        email=email,
        role=role,
        token_hash=hash_token(token),
        invited_by=actor.user,
        expires_at=timezone.now() + INVITATION_LIFETIME,
    )
    send_invitation_email(invitation, token)
    return invitation, token


def revoke_open_invitations(membership: Membership) -> int:
    """Depois que o papel ou o acesso de um membro muda, cancela os links pendentes enviados
    a ele e os que ele enviou: nenhum pode agir com a autoridade de antes da mudança."""
    return (
        Invitation.objects.filter(tenant=membership.tenant, accepted_at=None, revoked_at=None)
        .filter(models.Q(email__iexact=membership.user.email) | models.Q(invited_by=membership.user))
        .update(revoked_at=timezone.now())
    )


def find_open_invitation(token: str) -> Invitation | None:
    """O convite pendente e dentro da validade para `token`, numa empresa ativa, ou None."""
    invitation = (
        Invitation.objects.select_related("tenant").filter(token_hash=hash_token(token), tenant__is_active=True).first()
    )
    return invitation if invitation is not None and invitation.status == "pending" else None


@transaction.atomic
def accept_invitation(invitation: Invitation, user) -> Membership:
    """Entra na empresa (reativando um vínculo antigo com o papel do convite)."""
    invitation = Invitation.objects.select_for_update().get(pk=invitation.pk)
    if invitation.status != "pending":
        raise ValidationError(INVALID)
    membership = Membership.objects.select_for_update().filter(tenant=invitation.tenant, user=user).first()
    # Reconfere a autoridade de quem convidou agora, não só quando o link foi criado: ele pode
    # ter perdido papel ou acesso, ou a pessoa convidada pode ter virado proprietária.
    inviter = Membership.objects.filter(tenant=invitation.tenant, user=invitation.invited_by, is_active=True).first()
    try:
        # Ainda pode convidar (ex.: um administrador rebaixado a equipe não pode).
        if inviter is None or not role_has_permission(inviter.role, "members.manage"):
            raise ValidationError(INVALID)
        check_can_assign(inviter, invitation.role)
        if membership is not None and not membership.is_active:
            check_can_manage(inviter, membership)
    except ValidationError:
        raise ValidationError(INVALID) from None
    if membership is None:
        membership = Membership.objects.create(tenant=invitation.tenant, user=user, role=invitation.role)
    elif not membership.is_active:
        membership.role = invitation.role
        membership.is_active = True
        membership.save(update_fields=["role", "is_active", "updated_at"])
    # Já ativo (ex.: reativado depois do convite): convite nunca muda o papel de um membro
    # atual; isso passa por PATCH /members/ e suas regras.
    invitation.accepted_at = timezone.now()
    invitation.accepted_by = user
    invitation.save(update_fields=["accepted_at", "accepted_by", "updated_at"])
    return membership
