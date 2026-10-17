from datetime import datetime, time, timedelta

from django.utils import timezone
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from audit.services import record
from common.serializers import TenantPrimaryKeyRelatedField
from common.views import TenantAPIMixin, TenantScopedMixin, uuid_param
from crm.models import Customer
from identity.models import Membership
from scheduling.models import Appointment, AppointmentStatus, Professional, Service, TimeOff, WorkingHours
from scheduling.services import NEXT_SLOT_SEARCH_DAYS, available_slots, booking_conflict_guard, check_slot, next_slot

VIEW = "scheduling.view"
MANAGE = "scheduling.manage"
CONFIGURE = "scheduling.configure"


def date_param(request, name, required=False):
    value = request.query_params.get(name)
    if not value:
        if required:
            raise ValidationError({name: "Obrigatório (AAAA-MM-DD)."})
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        raise ValidationError({name: "Data inválida (AAAA-MM-DD)."}) from None


# --- Catalog and professionals (configuration) ------------------------------


class ServiceSerializer(serializers.ModelSerializer):
    class Meta:
        model = Service
        fields = ["id", "name", "description", "duration_minutes", "price", "is_active"]


class ServiceViewSet(
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """No delete: past appointments reference services. Deactivate instead."""

    queryset = Service.objects.all()
    serializer_class = ServiceSerializer
    tenant_permissions = {"read": VIEW, "write": CONFIGURE}


class ProfessionalSerializer(serializers.ModelSerializer):
    services = TenantPrimaryKeyRelatedField(queryset=Service.objects.all(), many=True, required=False)
    membership = TenantPrimaryKeyRelatedField(queryset=Membership.objects.all(), required=False, allow_null=True)

    class Meta:
        model = Professional
        fields = ["id", "name", "membership", "services", "is_active"]

    def validate_membership(self, membership):
        if membership is not None:
            taken = Professional.objects.filter(membership=membership)
            if self.instance is not None:
                taken = taken.exclude(pk=self.instance.pk)
            if taken.exists():
                raise serializers.ValidationError("Este membro já está vinculado a outro profissional.")
        return membership


class ProfessionalViewSet(
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """No delete: past appointments reference professionals. Deactivate instead."""

    queryset = Professional.objects.prefetch_related("services")
    serializer_class = ProfessionalSerializer
    tenant_permissions = {"read": VIEW, "write": CONFIGURE}

    @action(detail=True, methods=["get", "put"], url_path="working-hours")
    def working_hours(self, request, pk=None):
        """The professional's whole week. PUT replaces it atomically, so editing one
        interval can never collide with another that is about to change too."""
        professional = self.get_object()
        if request.method == "PUT":
            serializer = WeekSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            intervals = serializer.validated_data["intervals"]
            WorkingHours.objects.filter(professional=professional).delete()
            WorkingHours.objects.bulk_create(
                WorkingHours(tenant=request.tenant, professional=professional, **interval) for interval in intervals
            )
            record(
                "scheduling.working_hours_replaced",
                target=professional,
                changes={"intervals": serializer.data["intervals"]},
                request=request,
            )
        rows = WorkingHours.objects.filter(professional=professional).order_by("weekday", "start_time")
        return Response(WeekIntervalSerializer(rows, many=True).data)


class WeekIntervalSerializer(serializers.Serializer):
    weekday = serializers.ChoiceField(choices=list(range(7)))
    start_time = serializers.TimeField()
    end_time = serializers.TimeField()


class WeekSerializer(serializers.Serializer):
    intervals = WeekIntervalSerializer(many=True)

    def validate_intervals(self, intervals):
        if len(intervals) > 7 * 6:
            raise serializers.ValidationError("Intervalos demais para uma semana.")
        by_day: dict[int, list] = {}
        for interval in intervals:
            if interval["start_time"] >= interval["end_time"]:
                raise serializers.ValidationError("Cada intervalo precisa terminar depois de começar.")
            by_day.setdefault(interval["weekday"], []).append(interval)
        for day_intervals in by_day.values():
            day_intervals.sort(key=lambda i: i["start_time"])
            for previous, current in zip(day_intervals, day_intervals[1:], strict=False):
                if current["start_time"] < previous["end_time"]:
                    raise serializers.ValidationError("Há intervalos sobrepostos no mesmo dia.")
        return intervals


class WorkingHoursSerializer(serializers.ModelSerializer):
    professional = TenantPrimaryKeyRelatedField(queryset=Professional.objects.all())

    class Meta:
        model = WorkingHours
        fields = ["id", "professional", "weekday", "start_time", "end_time"]

    def validate(self, attrs):
        professional = attrs.get("professional", getattr(self.instance, "professional", None))
        weekday = attrs.get("weekday", getattr(self.instance, "weekday", None))
        start = attrs.get("start_time", getattr(self.instance, "start_time", None))
        end = attrs.get("end_time", getattr(self.instance, "end_time", None))
        if start >= end:
            raise serializers.ValidationError({"end_time": "Deve ser depois do início."})
        overlapping = WorkingHours.objects.filter(
            professional=professional, weekday=weekday, start_time__lt=end, end_time__gt=start
        )
        if self.instance is not None:
            overlapping = overlapping.exclude(pk=self.instance.pk)
        if overlapping.exists():
            raise serializers.ValidationError("Conflita com outro horário deste profissional no mesmo dia.")
        return attrs


class WorkingHoursViewSet(TenantScopedMixin, viewsets.ModelViewSet):
    queryset = WorkingHours.objects.all()
    serializer_class = WorkingHoursSerializer
    tenant_permissions = {"read": VIEW, "write": CONFIGURE}

    def get_queryset(self):
        queryset = super().get_queryset()
        if professional := uuid_param(self.request, "professional"):
            queryset = queryset.filter(professional_id=professional)
        return queryset


# --- Day-to-day agenda -------------------------------------------------------


class TimeOffSerializer(serializers.ModelSerializer):
    professional = TenantPrimaryKeyRelatedField(queryset=Professional.objects.all())

    class Meta:
        model = TimeOff
        fields = ["id", "professional", "starts_at", "ends_at", "reason"]

    def validate(self, attrs):
        starts_at = attrs.get("starts_at", getattr(self.instance, "starts_at", None))
        ends_at = attrs.get("ends_at", getattr(self.instance, "ends_at", None))
        if starts_at >= ends_at:
            raise serializers.ValidationError({"ends_at": "Deve ser depois do início."})
        return attrs


class TimeOffViewSet(TenantScopedMixin, viewsets.ModelViewSet):
    """Filters: `professional`, and `date_from` / `date_to` (AAAA-MM-DD, inclusive,
    tenant timezone), which keep any time off that overlaps those days."""

    queryset = TimeOff.objects.all()
    serializer_class = TimeOffSerializer
    tenant_permissions = {"read": VIEW, "write": MANAGE}

    def get_queryset(self):
        queryset = super().get_queryset()
        request = self.request
        tz = request.tenant.tzinfo
        if professional := uuid_param(request, "professional"):
            queryset = queryset.filter(professional_id=professional)
        if date_from := date_param(request, "date_from"):
            queryset = queryset.filter(ends_at__gt=datetime.combine(date_from, time.min, tzinfo=tz))
        if date_to := date_param(request, "date_to"):
            queryset = queryset.filter(starts_at__lt=datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=tz))
        return queryset


class AppointmentSerializer(serializers.ModelSerializer):
    customer = TenantPrimaryKeyRelatedField(queryset=Customer.objects.all())
    professional = TenantPrimaryKeyRelatedField(queryset=Professional.objects.all())
    service = TenantPrimaryKeyRelatedField(queryset=Service.objects.all())
    # Display names so agenda screens don't need extra lookups.
    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    # Lets the front desk call or message the customer from the agenda.
    customer_phone = serializers.CharField(source="customer.phone", read_only=True)
    professional_name = serializers.CharField(source="professional.name", read_only=True)
    service_name = serializers.CharField(source="service.name", read_only=True)

    class Meta:
        model = Appointment
        fields = [
            "id",
            "customer",
            "customer_name",
            "customer_phone",
            "professional",
            "professional_name",
            "service",
            "service_name",
            "starts_at",
            "ends_at",
            "status",
            "price",
            "notes",
            "confirmed_at",
            "cancelled_at",
            "cancellation_reason",
            "created_at",
        ]
        read_only_fields = [
            "ends_at",
            "status",
            "price",
            "confirmed_at",
            "cancelled_at",
            "cancellation_reason",
            "created_at",
        ]

    def validate(self, attrs):
        instance = self.instance
        if instance is not None and instance.status not in (AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED):
            raise serializers.ValidationError("Agendamentos concluídos, cancelados ou faltas não podem ser alterados.")

        # Re-check the slot only when something that affects it changes, so
        # editing notes doesn't fail after working hours were changed.
        if instance is None or {"starts_at", "professional", "service"} & attrs.keys():
            service = attrs.get("service", getattr(instance, "service", None))
            attrs["ends_at"] = check_slot(
                tenant=self.context["request"].tenant,
                professional=attrs.get("professional", getattr(instance, "professional", None)),
                service=service,
                starts_at=attrs.get("starts_at", getattr(instance, "starts_at", None)),
                exclude=instance,
            )
            if instance is None or service != instance.service:
                attrs["price"] = service.price
        return attrs


class AppointmentViewSet(
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Agenda. No delete: use the `cancel` action so the history is kept.

    Filters: `date_from` / `date_to` (AAAA-MM-DD, inclusive, tenant timezone),
    `professional`, `customer`, `status`; `ordering=-starts_at` for newest first.
    """

    queryset = Appointment.objects.select_related("customer", "professional", "service")
    serializer_class = AppointmentSerializer
    tenant_permissions = {"read": VIEW, "write": MANAGE}

    def get_queryset(self):
        queryset = super().get_queryset()
        request = self.request
        tz = request.tenant.tzinfo
        if date_from := date_param(request, "date_from"):
            queryset = queryset.filter(starts_at__gte=datetime.combine(date_from, time.min, tzinfo=tz))
        if date_to := date_param(request, "date_to"):
            queryset = queryset.filter(starts_at__lt=datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=tz))
        if professional := uuid_param(request, "professional"):
            queryset = queryset.filter(professional_id=professional)
        if customer := uuid_param(request, "customer"):
            queryset = queryset.filter(customer_id=customer)
        if status := request.query_params.get("status"):
            queryset = queryset.filter(status=status)
        if request.query_params.get("ordering") == "-starts_at":
            queryset = queryset.order_by("-starts_at")
        return queryset

    def perform_create(self, serializer):
        with booking_conflict_guard():
            super().perform_create(serializer)

    def perform_update(self, serializer):
        with booking_conflict_guard():
            serializer.save()

    def _transition(self, status, reason=""):
        appointment = self.get_object()
        previous = appointment.status
        appointment.transition_to(status, reason=reason)
        appointment.save()
        record(
            f"scheduling.appointment_{status}",
            target=appointment,
            changes={"from": previous, "to": status, "reason": reason},
            request=self.request,
        )
        return Response(self.get_serializer(appointment).data)

    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        return self._transition(AppointmentStatus.CONFIRMED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        return self._transition(AppointmentStatus.CANCELLED, reason=str(request.data.get("reason", ""))[:200])

    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        return self._transition(AppointmentStatus.COMPLETED)

    @action(detail=True, methods=["post"], url_path="no-show")
    def no_show(self, request, pk=None):
        return self._transition(AppointmentStatus.NO_SHOW)


def _service_and_professionals(request):
    """The active `service` and the professionals to search (all, or `professional`)."""
    service_id = uuid_param(request, "service")
    if service_id is None:
        raise ValidationError({"service": "Obrigatório."})
    service = Service.objects.for_tenant(request.tenant).filter(pk=service_id, is_active=True).first()
    if service is None:
        raise ValidationError({"service": "Serviço não encontrado."})
    professionals = Professional.objects.for_tenant(request.tenant)
    if professional := uuid_param(request, "professional"):
        professionals = professionals.filter(pk=professional)
    return service, professionals


class AvailabilityView(TenantAPIMixin, APIView):
    """Free slots: `?service=<id>&date=AAAA-MM-DD[&professional=<id>][&exclude=<appointment id>]`.

    `exclude` lets a reschedule offer times overlapping the appointment being moved.
    """

    tenant_permissions = {"read": VIEW}

    def get(self, request):
        tenant = request.tenant
        service, professionals = _service_and_professionals(request)

        slots = available_slots(
            tenant=tenant,
            service=service,
            day=date_param(request, "date", required=True),
            professionals=professionals,
            exclude=uuid_param(request, "exclude"),
        )
        return Response({"slots": slots})


class NextSlotView(TenantAPIMixin, APIView):
    """Earliest free slot: `?service=<id>[&from=AAAA-MM-DD][&professional=<id>]`.

    Looks up to `NEXT_SLOT_SEARCH_DAYS` days ahead from `from` (default: today in the
    tenant's timezone). Answers `{"slot": null}` when nothing is free in that range.
    """

    tenant_permissions = {"read": VIEW}

    def get(self, request):
        tenant = request.tenant
        service, professionals = _service_and_professionals(request)
        today = timezone.now().astimezone(tenant.tzinfo).date()
        from_day = max(date_param(request, "from") or today, today)

        slot = next_slot(tenant=tenant, service=service, from_day=from_day, professionals=professionals)
        return Response({"slot": slot, "searched_days": NEXT_SLOT_SEARCH_DAYS})
