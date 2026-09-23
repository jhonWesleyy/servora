from rest_framework import generics, serializers, viewsets

from common.views import TenantScopedMixin
from identity.models import Membership, User


class UserMembershipSerializer(serializers.ModelSerializer):
    tenant_id = serializers.UUIDField(source="tenant.id")
    tenant_name = serializers.CharField(source="tenant.name")
    tenant_slug = serializers.CharField(source="tenant.slug")

    class Meta:
        model = Membership
        fields = ["tenant_id", "tenant_name", "tenant_slug", "role"]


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
    email = serializers.EmailField(source="user.email")
    full_name = serializers.CharField(source="user.full_name")

    class Meta:
        model = Membership
        fields = ["id", "email", "full_name", "role", "is_active", "created_at"]


class MemberViewSet(TenantScopedMixin, viewsets.ReadOnlyModelViewSet):
    queryset = Membership.objects.select_related("user").order_by("created_at")
    serializer_class = MemberSerializer
    tenant_permissions = {"read": "members.view"}
