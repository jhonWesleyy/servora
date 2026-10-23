from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from audit.services import record
from common.document_serializers import LineItemSerializer, PricedDocumentSerializer
from common.serializers import TenantPrimaryKeyRelatedField
from common.views import TenantScopedMixin, search_documents, uuid_param
from crm.models import Customer
from permissions.roles import role_has_permission
from quotes.approvals import approval_url
from quotes.models import Quote, QuoteItem, QuoteStatus
from quotes.services import promote_lead
from work_orders.api import WorkOrderSerializer
from work_orders.services import create_from_quote


class QuoteItemSerializer(LineItemSerializer):
    class Meta(LineItemSerializer.Meta):
        model = QuoteItem


class QuoteSerializer(PricedDocumentSerializer):
    sequence_key = "quote"
    item_parent_field = "quote"

    customer = TenantPrimaryKeyRelatedField(queryset=Customer.objects.all())
    items = QuoteItemSerializer(many=True, required=False)
    discount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, required=False)
    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    customer_phone = serializers.CharField(source="customer.phone", read_only=True)
    is_expired = serializers.BooleanField(read_only=True)
    work_order = serializers.SerializerMethodField()
    work_order_number = serializers.SerializerMethodField()
    approval_url = serializers.SerializerMethodField()

    class Meta:
        model = Quote
        fields = [
            "id",
            "number",
            "customer",
            "customer_name",
            "customer_phone",
            "address",
            "address_summary",
            "status",
            "valid_until",
            "notes",
            "items",
            "subtotal",
            "discount",
            "total",
            "is_expired",
            "sent_at",
            "decided_at",
            "rejection_reason",
            "work_order",
            "work_order_number",
            "approval_url",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "number",
            "status",
            "subtotal",
            "total",
            "sent_at",
            "decided_at",
            "rejection_reason",
            "created_at",
            "updated_at",
        ]

    def get_work_order(self, quote):
        work_order = getattr(quote, "work_order", None)
        return str(work_order.id) if work_order is not None else None

    def get_approval_url(self, quote):
        # Só existe enquanto o cliente pode responder: link de um envio, que vale até a decisão.
        return approval_url(quote) if quote.status == QuoteStatus.SENT else None

    def get_work_order_number(self, quote):
        work_order = getattr(quote, "work_order", None)
        return work_order.number if work_order is not None else None

    def validate(self, attrs):
        if self.instance is not None and self.instance.status != QuoteStatus.DRAFT:
            raise serializers.ValidationError("Somente rascunhos podem ser editados. Use `revise` antes.")
        return super().validate(attrs)


class QuoteViewSet(TenantScopedMixin, viewsets.ModelViewSet):
    """Orçamentos. Só rascunhos podem ser editados ou excluídos. Filtros: `status`, `customer`, `q`.

    Ações: `send`, `approve`, `reject` (`{"reason"}`), `revise` (volta para rascunho),
    `convert` (aprovado → OS; também exige `work_orders.manage`). Enviado, o orçamento traz
    `approval_url`, o link para o cliente aprovar ou recusar sozinho (`quotes.approvals`).
    """

    queryset = Quote.objects.select_related("tenant", "customer", "address", "work_order").prefetch_related("items")
    serializer_class = QuoteSerializer
    tenant_permissions = {"read": "quotes.view", "write": "quotes.manage"}

    def get_queryset(self):
        queryset = super().get_queryset()
        if status_ := self.request.query_params.get("status"):
            queryset = queryset.filter(status=status_)
        if customer := uuid_param(self.request, "customer"):
            queryset = queryset.filter(customer_id=customer)
        return search_documents(queryset, self.request)

    def perform_destroy(self, instance):
        if instance.status != QuoteStatus.DRAFT:
            raise ValidationError("Somente rascunhos podem ser excluídos.")
        instance.delete()

    def _locked_quote(self):
        return Quote.objects.select_for_update().select_related("tenant", "customer").get(pk=self.get_object().pk)

    def _transition(self, quote, new_status, reason="", extra_changes=None):
        previous = quote.status
        quote.transition_to(new_status, reason=reason)
        quote.save()
        record(
            f"quotes.quote_{new_status}",
            target=quote,
            changes={"from": previous, "to": new_status, "reason": reason, **(extra_changes or {})},
            request=self.request,
        )

    def _respond(self, quote):
        return Response(self.get_serializer(self.get_queryset().get(pk=quote.pk)).data)

    @action(detail=True, methods=["post"])
    def send(self, request, pk=None):
        quote = self._locked_quote()
        self._transition(quote, QuoteStatus.SENT)
        return self._respond(quote)

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        quote = self._locked_quote()
        extra = {"customer_promoted_from_lead": True} if promote_lead(quote) else {}
        self._transition(quote, QuoteStatus.APPROVED, extra_changes=extra)
        return self._respond(quote)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        quote = self._locked_quote()
        self._transition(quote, QuoteStatus.REJECTED, reason=str(request.data.get("reason", ""))[:200])
        return self._respond(quote)

    @action(detail=True, methods=["post"])
    def revise(self, request, pk=None):
        quote = self._locked_quote()
        self._transition(quote, QuoteStatus.DRAFT)
        return self._respond(quote)

    @action(detail=True, methods=["post"])
    def convert(self, request, pk=None):
        if not role_has_permission(request.membership.role, "work_orders.manage"):
            raise PermissionDenied("Seu papel não permite criar ordens de serviço.")
        quote = self._locked_quote()
        self._transition(quote, QuoteStatus.CONVERTED)
        work_order = create_from_quote(quote, actor=request.user)
        return Response(WorkOrderSerializer(work_order, context=self.get_serializer_context()).data, status=201)
