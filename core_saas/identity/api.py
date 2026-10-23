from django.core.cache import cache
from django.utils import timezone
from rest_framework import generics, mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import Throttled
from rest_framework.response import Response
from rest_framework.throttling import BaseThrottle, ScopedRateThrottle
from rest_framework.views import APIView

from audit.services import record
from common.views import TenantScopedMixin
from identity.accounts import send_email_confirmation
from identity.auth import RESEND_INTERVAL
from identity.invitations import check_can_assign, check_can_manage, create_invitation, revoke_open_invitations
from identity.models import Invitation, Membership, User
from permissions.roles import permissions_for


class UserMembershipSerializer(serializers.ModelSerializer):
    tenant_id = serializers.UUIDField(source="tenant.id")
    tenant_name = serializers.CharField(source="tenant.name")
    tenant_slug = serializers.CharField(source="tenant.slug")
    permissions = serializers.SerializerMethodField()
    # O técnico ligado a este acesso: a tela "Hoje" abre direto nas visitas dele.
    professional_id = serializers.SerializerMethodField()

    class Meta:
        model = Membership
        fields = ["tenant_id", "tenant_name", "tenant_slug", "role", "permissions", "professional_id"]

    def get_permissions(self, membership):
        return permissions_for(membership.role)

    def get_professional_id(self, membership):
        professional = getattr(membership, "professional", None)
        return str(professional.id) if professional is not None and professional.is_active else None


class MeSerializer(serializers.ModelSerializer):
    memberships = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "email", "full_name", "email_confirmed", "memberships"]

    def get_memberships(self, user):
        memberships = user.memberships.filter(is_active=True, tenant__is_active=True).select_related(
            "tenant", "professional"
        )
        return UserMembershipSerializer(memberships, many=True).data


class MeView(generics.RetrieveAPIView):
    """O usuário logado e as empresas em que pode atuar (para o seletor de empresa)."""

    serializer_class = MeSerializer

    def get_object(self):
        return self.request.user


class ResendEmailConfirmationView(APIView):
    """Manda de novo o link de confirmação para quem ainda não confirmou o e-mail."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth_email"

    def post(self, request):
        user = request.user
        if user.email_confirmed:
            return Response(status=status.HTTP_204_NO_CONTENT)
        if cache.add(f"identity:email-confirmation:{user.pk}", 1, timeout=RESEND_INTERVAL):
            send_email_confirmation(user)
        return Response(status=status.HTTP_202_ACCEPTED)


class MemberSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source="user.email", read_only=True)
    full_name = serializers.CharField(source="user.full_name", read_only=True)
    professional = serializers.SerializerMethodField()

    class Meta:
        model = Membership
        fields = ["id", "email", "full_name", "role", "is_active", "professional", "created_at"]
        read_only_fields = ["created_at"]

    def get_professional(self, membership):
        """O profissional ligado a este login (definido na página do profissional)."""
        professional = getattr(membership, "professional", None)
        return {"id": professional.id, "name": professional.name} if professional else None


class MemberViewSet(
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """A equipe. Altera `role` ou `is_active` (sem exclusão: a auditoria referencia os membros).
    Gente nova entra por convite."""

    queryset = Membership.objects.select_related("user", "professional").order_by("created_at")
    serializer_class = MemberSerializer
    tenant_permissions = {"read": "members.view", "write": "members.manage"}

    def perform_update(self, serializer):
        actor = self.request.membership
        target = serializer.instance
        assert target is not None
        # ValidationError do Django vira 400 (common.exceptions).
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
            # Um link criado antes desta mudança não pode desfazê-la.
            revoke_open_invitations(membership)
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
    """Convites em aberto. Criar (e `resend`) responde com o `token` do link uma única vez;
    ele nunca mais é mostrado. Excluir cancela o convite."""

    queryset = Invitation.objects.select_related("invited_by").filter(accepted_at=None, revoked_at=None)
    serializer_class = InvitationSerializer
    tenant_permissions = {"read": "members.view", "write": "members.manage"}
    throttle_scope = "invitations"

    def get_throttles(self) -> list[BaseThrottle]:
        # Só criar e reenviar mandam e-mail; listar e cancelar não têm limite.
        return [ScopedRateThrottle()] if self.action in ("create", "resend") else []

    def _invite(self, email, role):
        """Cria o convite e o e-mail, no máximo um por endereço a cada poucos minutos, para que
        criar ou reenviar sem parar não sirva para lotar a caixa de alguém. A vez é contada por
        empresa: uma global deixaria uma empresa bloquear (e descobrir) os convites de outra."""
        key = f"identity:invitation-email:{self.request.tenant.id}:{email.strip().lower()}"
        if not cache.add(key, 1, timeout=RESEND_INTERVAL):
            # Sem `wait`: o DRF acrescentaria "Espera-se que..." à mensagem.
            raise Throttled(
                detail="Acabamos de enviar um convite para este e-mail. Espere alguns minutos para enviar de novo.",
            )
        try:
            return create_invitation(actor=self.request.membership, email=email, role=role)
        except Exception:
            # Convite recusado (ex.: sem permissão para o papel): nenhum e-mail saiu, a vez continua livre.
            cache.delete(key)
            raise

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
        invitation, token = self._invite(serializer.validated_data["email"], serializer.validated_data["role"])
        return self._created(invitation, token, "identity.invitation_created")

    @action(detail=True, methods=["post"])
    def resend(self, request, pk=None):
        """Um link novo (e mais 7 dias); o link anterior para de funcionar."""
        old = self.get_object()
        invitation, token = self._invite(old.email, old.role)
        return self._created(invitation, token, "identity.invitation_created")

    def perform_destroy(self, instance):
        instance.revoked_at = timezone.now()
        instance.save(update_fields=["revoked_at", "updated_at"])
        record("identity.invitation_revoked", target=instance, changes={"email": instance.email}, request=self.request)
