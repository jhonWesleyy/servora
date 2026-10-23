from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from audit.services import record
from common.document_serializers import LineItemSerializer, PricedDocumentSerializer
from common.serializers import TenantPrimaryKeyRelatedField
from common.views import TenantScopedMixin, search_documents, uuid_param
from crm.models import Customer
from scheduling.models import Professional
from work_orders.models import WorkOrder, WorkOrderHistory, WorkOrderItem, WorkOrderStatus
from work_orders.services import SEQUENCE_KEY, log_status


class WorkOrderItemSerializer(LineItemSerializer):
    class Meta(LineItemSerializer.Meta):
        model = WorkOrderItem


class HistorySerializer(serializers.ModelSerializer):
    actor = serializers.EmailField(source="actor.email", default=None, read_only=True)

    class Meta:
        model = WorkOrderHistory
        fields = ["from_status", "to_status", "note", "actor", "created_at"]


class WorkOrderSerializer(PricedDocumentSerializer):
    sequence_key = SEQUENCE_KEY
    item_parent_field = "work_order"

    customer = TenantPrimaryKeyRelatedField(queryset=Customer.objects.all())
    assigned_to = TenantPrimaryKeyRelatedField(queryset=Professional.objects.all(), required=False, allow_null=True)
    items = WorkOrderItemSerializer(many=True, required=False)
    discount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, required=False)
    history = HistorySerializer(many=True, read_only=True)
    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    customer_phone = serializers.CharField(source="customer.phone", read_only=True)
    assigned_to_name = serializers.CharField(source="assigned_to.name", read_only=True, default=None)
    quote_number = serializers.IntegerField(source="quote.number", read_only=True, default=None)

    class Meta:
        model = WorkOrder
        fields = [
            "id",
            "number",
            "customer",
            "customer_name",
            "customer_phone",
            "quote",
            "quote_number",
            "address",
            "address_summary",
            "assigned_to",
            "assigned_to_name",
            "status",
            "scheduled_for",
            "notes",
            "items",
            "subtotal",
            "discount",
            "total",
            "started_at",
            "completed_at",
            "cancelled_at",
            "history",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "number",
            "quote",
            "status",
            "subtotal",
            "total",
            "started_at",
            "completed_at",
            "cancelled_at",
            "created_at",
            "updated_at",
        ]

    def validate(self, attrs):
        instance = self.instance
        if instance is not None:
            if instance.is_closed:
                raise serializers.ValidationError("OS concluída ou cancelada não pode ser alterada.")
            if instance.quote_id and "customer" in attrs and attrs["customer"] != instance.customer:
                raise serializers.ValidationError({"customer": "OS gerada de orçamento não pode trocar de cliente."})
        return super().validate(attrs)


class WorkOrderViewSet(
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Sem exclusão: use `cancel`. Filtros: `status`, `customer`, `assigned_to`, `q`.

    Ações (com `{"note"}` opcional): `start` (também retoma), `hold`, `complete`, `cancel`.
    """

    queryset = WorkOrder.objects.select_related("customer", "address", "assigned_to", "quote").prefetch_related(
        "items", "history__actor"
    )
    serializer_class = WorkOrderSerializer
    tenant_permissions = {"read": "work_orders.view", "write": "work_orders.manage"}

    def get_queryset(self):
        queryset = super().get_queryset()
        request = self.request
        if status := request.query_params.get("status"):
            queryset = queryset.filter(status=status)
        if customer := uuid_param(request, "customer"):
            queryset = queryset.filter(customer_id=customer)
        if assigned_to := uuid_param(request, "assigned_to"):
            queryset = queryset.filter(assigned_to_id=assigned_to)
        return search_documents(queryset, request)

    def perform_create(self, serializer):
        super().perform_create(serializer)
        log_status(serializer.instance, "", WorkOrderStatus.OPEN, actor=self.request.user)

    def _transition(self, status):
        work_order = WorkOrder.objects.filter(pk=self.get_object().pk).select_for_update().get()
        previous = work_order.status
        data = self.request.data
        note = str(data.get("note", "") if isinstance(data, dict) else "")[:500]
        work_order.transition_to(status)
        work_order.save()
        log_status(work_order, previous, status, actor=self.request.user, note=note)
        record(
            f"work_orders.work_order_{status}",
            target=work_order,
            changes={"from": previous, "to": status, "note": note},
            request=self.request,
        )
        return Response(self.get_serializer(self.get_queryset().get(pk=work_order.pk)).data)

    @action(detail=True, methods=["post"])
    def start(self, request, pk=None):
        return self._transition(WorkOrderStatus.IN_PROGRESS)

    @action(detail=True, methods=["post"])
    def hold(self, request, pk=None):
        return self._transition(WorkOrderStatus.ON_HOLD)

    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        return self._transition(WorkOrderStatus.COMPLETED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        return self._transition(WorkOrderStatus.CANCELLED)
