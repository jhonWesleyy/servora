from django.utils import timezone
from rest_framework import generics, mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from audit.services import record
from common.views import TenantScopedMixin
from identity.invitations import check_can_assign, check_can_manage, create_invitation, revoke_open_invitations
from identity.models import Invitation, Membership, User
from permissions.roles import permissions_for


class UserMembershipSerializer(serializers.ModelSerializer):
    tenant_id = serializers.UUIDField(source="tenant.id")
    tenant_name = serializers.CharField(source="tenant.name")
    tenant_slug = serializers.CharField(source="tenant.slug")
    permissions = serializers.SerializerMethodField()

    class Meta:
        model = Membership
        fields = ["tenant_id", "tenant_name", "tenant_slug", "role", "permissions"]

    def get_permissions(self, membership):
        return permissions_for(membership.role)


class MeSerializer(serializers.ModelSerializer):
    memberships = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "email", "full_name", "memberships"]

    def get_memberships(self, user):
        memberships = user.memberships.filter(is_active=True, tenant__is_active=True).select_related("tenant")
        return UserMembershipSerializer(memberships, many=True).data


class MeView(generics.RetrieveAPIView):
    """The logged-in user and the tenants they can act on (for the tenant switcher)."""

    serializer_class = MeSerializer

    def get_object(self):
        return self.request.user


class MemberSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source="user.email", read_only=True)
    full_name = serializers.CharField(source="user.full_name", read_only=True)
    professional = serializers.SerializerMethodField()

    class Meta:
        model = Membership
        fields = ["id", "email", "full_name", "role", "is_active", "professional", "created_at"]
        read_only_fields = ["created_at"]

    def get_professional(self, membership):
        """The professional this login is linked to (set on the professional's page)."""
        professional = getattr(membership, "professional", None)
        return {"id": professional.id, "name": professional.name} if professional else None


class MemberViewSet(
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """The team. Change `role` or `is_active` (no delete: the audit log references members).
    New people join through invitations."""

    queryset = Membership.objects.select_related("user", "professional").order_by("created_at")
    serializer_class = MemberSerializer
    tenant_permissions = {"read": "members.view", "write": "members.manage"}

    def perform_update(self, serializer):
        actor = self.request.membership
        target = serializer.instance
        assert target is not None
        # Django ValidationErrors become 400s (common.exceptions).
        check_can_manage(actor, target)
        if "role" in serializer.validated_data:
            check_can_assign(actor, serializer.validated_data["role"])
        before = {"role": target.role, "is_active": target.is_active}
        membership = serializer.save()
        changes = {
            field: [before[field], getattr(membership, field)]
            for field in before
            if before[field] != getattr(membership, field)
        }
        if changes:
            # A link made before this change must not undo it.
            revoke_open_invitations(membership.tenant, membership.user.email)
            record("identity.member_updated", target=membership, changes=changes, request=self.request)


class InvitationSerializer(serializers.ModelSerializer):
    status = serializers.CharField(read_only=True)
    invited_by = serializers.CharField(source="invited_by.full_name", read_only=True, default="")

    class Meta:
        model = Invitation
        fields = ["id", "email", "role", "status", "invited_by", "expires_at", "created_at"]
        read_only_fields = ["expires_at", "created_at"]


class InvitationViewSet(
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Open invitations. Create (and `resend`) answer with the one-time `token` for the
    link; it is never shown again. Delete revokes."""

    queryset = Invitation.objects.select_related("invited_by").filter(accepted_at=None, revoked_at=None)
    serializer_class = InvitationSerializer
    tenant_permissions = {"read": "members.view", "write": "members.manage"}

    def _created(self, invitation, token, action_name):
        record(
            action_name,
            target=invitation,
            changes={"email": invitation.email, "role": invitation.role},
            request=self.request,
        )
        return Response({**InvitationSerializer(invitation).data, "token": token}, status=status.HTTP_201_CREATED)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        invitation, token = create_invitation(
            actor=self.request.membership,
            email=serializer.validated_data["email"],
            role=serializer.validated_data["role"],
        )
        return self._created(invitation, token, "identity.invitation_created")

    @action(detail=True, methods=["post"])
    def resend(self, request, pk=None):
        """A fresh link (and 7 more days); the previous link stops working."""
        old = self.get_object()
        invitation, token = create_invitation(actor=self.request.membership, email=old.email, role=old.role)
        return self._created(invitation, token, "identity.invitation_created")

    def perform_destroy(self, instance):
        instance.revoked_at = timezone.now()
        instance.save(update_fields=["revoked_at", "updated_at"])
        record("identity.invitation_revoked", target=instance, changes={"email": instance.email}, request=self.request)
