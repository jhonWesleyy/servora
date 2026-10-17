from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Max, Min, Q
from django.utils import timezone
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from audit.services import record
from common.serializers import TenantPrimaryKeyRelatedField
from common.views import TenantScopedMixin, uuid_param
from crm.models import CommunicationConsent, Customer, Tag, normalize_phone


class TagSerializer(serializers.ModelSerializer):
    class Meta:
        model = Tag
        fields = ["id", "name", "color"]

    def validate_name(self, value):
        tags = Tag.objects.for_tenant(self.context["request"].tenant).filter(name__iexact=value)
        if self.instance is not None:
            tags = tags.exclude(pk=self.instance.pk)
        if tags.exists():
            raise serializers.ValidationError("Já existe uma etiqueta com este nome.")
        return value


class ConsentSerializer(serializers.ModelSerializer):
    class Meta:
        model = CommunicationConsent
        fields = ["channel", "granted", "source", "updated_at"]
        read_only_fields = ["updated_at"]


class CustomerSerializer(serializers.ModelSerializer):
    phone = serializers.CharField(max_length=30, required=False, allow_blank=True)
    tags = TenantPrimaryKeyRelatedField(queryset=Tag.objects.all(), many=True, required=False)
    consents = ConsentSerializer(many=True, read_only=True)
    # Anotados pelo CustomerViewSet; ausentes (null) nas respostas de criação/edição.
    last_visit_at = serializers.SerializerMethodField()
    next_appointment_at = serializers.SerializerMethodField()

    class Meta:
        model = Customer
        fields = [
            "id",
            "full_name",
            "phone",
            "email",
            "birth_date",
            "status",
            "source",
            "notes",
            "tags",
            "consents",
            "last_visit_at",
            "next_appointment_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def get_last_visit_at(self, obj):
        value = getattr(obj, "last_visit_at", None)
        return value and serializers.DateTimeField().to_representation(value)

    def get_next_appointment_at(self, obj):
        value = getattr(obj, "next_appointment_at", None)
        return value and serializers.DateTimeField().to_representation(value)

    def validate_phone(self, value):
        try:
            phone = normalize_phone(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from None
        if phone:
            customers = Customer.objects.for_tenant(self.context["request"].tenant).filter(phone=phone)
            if self.instance is not None:
                customers = customers.exclude(pk=self.instance.pk)
            if customers.exists():
                raise serializers.ValidationError("Já existe um cliente com este telefone.")
        return phone


class TagViewSet(TenantScopedMixin, viewsets.ModelViewSet):
    queryset = Tag.objects.all()
    serializer_class = TagSerializer
    tenant_permissions = {"read": "crm.view", "write": "crm.manage"}


class CustomerViewSet(
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Sem exclusão: clientes são referenciados por horários. Use a situação `inactive`
    (a anonimização da LGPD será um fluxo próprio)."""

    queryset = Customer.objects.prefetch_related("tags", "consents")
    serializer_class = CustomerSerializer
    tenant_permissions = {"read": "crm.view", "write": "crm.manage"}

    def get_queryset(self):
        # Situações como texto para não importar scheduling (que já depende de crm).
        open_statuses = ["scheduled", "confirmed"]
        queryset = (
            super()
            .get_queryset()
            .annotate(
                last_visit_at=Max("appointments__starts_at", filter=Q(appointments__status="completed")),
                next_appointment_at=Min(
                    "appointments__starts_at",
                    filter=Q(appointments__status__in=open_statuses, appointments__starts_at__gte=timezone.now()),
                ),
            )
            # A agregação descarta o Meta.ordering; a paginação precisa de ordem estável (o id desempata nomes iguais).
            .order_by("full_name", "id")
        )
        params = self.request.query_params
        if q := params.get("q"):
            digits = "".join(ch for ch in q if ch.isdigit())
            match = Q(full_name__icontains=q) | Q(email__icontains=q)
            if digits:
                match |= Q(phone__contains=digits)
            queryset = queryset.filter(match)
        if status := params.get("status"):
            queryset = queryset.filter(status=status)
        if tag := uuid_param(self.request, "tag"):
            queryset = queryset.filter(tags__id=tag)
        return queryset

    @action(detail=True, methods=["post"], url_path="consents")
    def set_consent(self, request, pk=None):
        """Concede ou revoga o consentimento de um canal: `{"channel", "granted", "source"}`."""
        customer = self.get_object()
        serializer = ConsentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        consent, _ = CommunicationConsent.objects.update_or_create(
            tenant=request.tenant,
            customer=customer,
            channel=data["channel"],
            defaults={"granted": data["granted"], "source": data.get("source", "")},
        )
        record(
            "crm.consent_changed",
            target=customer,
            changes={"channel": consent.channel, "granted": consent.granted, "source": consent.source},
            request=request,
        )
        return Response(ConsentSerializer(consent).data)
