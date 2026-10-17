"""Team invitations and the rules for who may change whose access.

Invites travel as a link the inviter shares by hand (WhatsApp, e-mail) until
the platform sends e-mail itself. Holding the link is what proves the invite:
keep tokens long, single-use and short-lived.
"""

import hashlib
import secrets
from datetime import timedelta

from django.core.exceptions import ValidationError
from django.db import models, transaction
from django.utils import timezone

from identity.models import Invitation, Membership
from permissions.roles import Role, role_has_permission

INVITATION_LIFETIME = timedelta(days=7)
INVALID = "Este convite não é mais válido. Peça um novo a quem convidou você."


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def check_can_assign(actor: Membership, role: str) -> None:
    """Only owners hand out or take away the owner role."""
    if role == Role.OWNER and actor.role != Role.OWNER:
        raise ValidationError({"role": "Só o proprietário pode convidar ou promover outro proprietário."})


def check_can_manage(actor: Membership, target: Membership) -> None:
    """Nobody edits their own access (no self-lockout, and an owner always remains:
    the owner making the change keeps their role). Owners are managed only by owners."""
    if target.pk == actor.pk:
        raise ValidationError("Você não pode alterar o seu próprio acesso. Peça a outro proprietário.")
    if target.role == Role.OWNER and actor.role != Role.OWNER:
        raise ValidationError("Só o proprietário pode alterar o acesso de outro proprietário.")


@transaction.atomic
def create_invitation(*, actor: Membership, email: str, role: str) -> tuple[Invitation, str]:
    """New invite (replacing any open one for the same e-mail). Returns it with the raw token."""
    email = email.strip().lower()
    check_can_assign(actor, role)
    tenant = actor.tenant
    existing = Membership.objects.filter(tenant=tenant, user__email__iexact=email).first()
    if existing is not None:
        if existing.is_active:
            raise ValidationError({"email": "Esta pessoa já faz parte da equipe."})
        # Accepting reactivates this membership with the invited role, so the same rules as
        # editing it apply (an admin can't bring back a former owner as someone else).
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
    return invitation, token


def revoke_open_invitations(membership: Membership) -> int:
    """After a member's role or access changes, cancel the pending links sent to them and
    the ones they sent: neither may act on authority from before the change."""
    return (
        Invitation.objects.filter(tenant=membership.tenant, accepted_at=None, revoked_at=None)
        .filter(models.Q(email__iexact=membership.user.email) | models.Q(invited_by=membership.user))
        .update(revoked_at=timezone.now())
    )


def find_open_invitation(token: str) -> Invitation | None:
    """The pending, unexpired invite for `token` in an active tenant, or None."""
    invitation = (
        Invitation.objects.select_related("tenant").filter(token_hash=hash_token(token), tenant__is_active=True).first()
    )
    return invitation if invitation is not None and invitation.status == "pending" else None


@transaction.atomic
def accept_invitation(invitation: Invitation, user) -> Membership:
    """Join the tenant (reactivating a former membership with the invited role)."""
    invitation = Invitation.objects.select_for_update().get(pk=invitation.pk)
    if invitation.status != "pending":
        raise ValidationError(INVALID)
    membership = Membership.objects.select_for_update().filter(tenant=invitation.tenant, user=user).first()
    # Re-check the inviter's authority now, not just when the link was made: they may have
    # lost their role or access, or the person may have become an owner since.
    inviter = Membership.objects.filter(tenant=invitation.tenant, user=invitation.invited_by, is_active=True).first()
    try:
        # Still allowed to invite at all (e.g. an admin demoted to staff is not).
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
    # Already active (e.g. reactivated after the invite was sent): an invite never changes a
    # current member's role; that goes through PATCH /members/ and its rules.
    invitation.accepted_at = timezone.now()
    invitation.accepted_by = user
    invitation.save(update_fields=["accepted_at", "accepted_by", "updated_at"])
    return membership
