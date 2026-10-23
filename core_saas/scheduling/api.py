from datetime import timedelta

from django.utils import timezone
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from audit.services import record
from common.dates import start_of_day
from common.serializers import TenantPrimaryKeyRelatedField
from common.views import TenantAPIMixin, TenantScopedMixin, date_param, requested_period, uuid_param
from crm.addresses import resolve_address
from crm.models import Address, Customer
from identity.models import Membership
from permissions.roles import role_has_permission
from scheduling.confirmations import OPEN_STATUSES, confirmation_url
from scheduling.models import Appointment, AppointmentStatus, Professional, Service, TimeOff, WorkingHours
from scheduling.services import NEXT_SLOT_SEARCH_DAYS, available_slots, booking_conflict_guard, check_slot, next_slot
from work_orders.models import WorkOrder, WorkOrderStatus
from work_orders.services import start_for_visit

VIEW = "scheduling.view"
MANAGE = "scheduling.manage"
CONFIGURE = "scheduling.configure"


# --- Catálogo e profissionais (configuração) --------------------------------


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
    """Sem exclusão: horários antigos referenciam o serviço. Desative em vez de apagar."""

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
                raise serializers.ValidationError("Este membro já está vinculado a outro técnico.")
        return membership


class ProfessionalViewSet(
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Sem exclusão: horários antigos referenciam o profissional. Desative em vez de apagar."""

    queryset = Professional.objects.prefetch_related("services")
    serializer_class = ProfessionalSerializer
    tenant_permissions = {"read": VIEW, "write": CONFIGURE}

    @action(detail=True, methods=["get", "put"], url_path="working-hours")
    def working_hours(self, request, pk=None):
        """A semana inteira do profissional. O PUT a substitui de uma vez, para a edição de um
        intervalo nunca colidir com outro que também está mudando."""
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
            raise serializers.ValidationError("Conflita com outro intervalo do expediente deste técnico no mesmo dia.")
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


# --- Agenda do dia a dia -------------------------------------------------------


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
    """Filtros: `professional` e `date_from` / `date_to` (AAAA-MM-DD, inclusivos, no fuso
    da empresa), que mantêm qualquer bloqueio que encoste nesses dias."""

    queryset = TimeOff.objects.all()
    serializer_class = TimeOffSerializer
    tenant_permissions = {"read": VIEW, "write": MANAGE}

    def get_queryset(self):
        queryset = super().get_queryset()
        request = self.request
        if professional := uuid_param(request, "professional"):
            queryset = queryset.filter(professional_id=professional)
        # Mantém qualquer bloqueio que encoste no período (pode começar antes ou terminar depois).
        start, end = requested_period(request)
        if start:
            queryset = queryset.filter(ends_at__gt=start)
        if end:
            queryset = queryset.filter(starts_at__lt=end)
        return queryset


class AppointmentSerializer(serializers.ModelSerializer):
    customer = TenantPrimaryKeyRelatedField(queryset=Customer.objects.all())
    professional = TenantPrimaryKeyRelatedField(queryset=Professional.objects.all())
    service = TenantPrimaryKeyRelatedField(queryset=Service.objects.all())
    # Sem endereço informado, a visita usa o da OS ou o endereço principal do cliente.
    address = TenantPrimaryKeyRelatedField(queryset=Address.objects.all(), required=False, allow_null=True)
    work_order = TenantPrimaryKeyRelatedField(queryset=WorkOrder.objects.all(), required=False, allow_null=True)
    address_summary = serializers.CharField(source="address.summary", read_only=True, default=None)
    address_reference = serializers.CharField(source="address.reference", read_only=True, default=None)
    work_order_number = serializers.IntegerField(source="work_order.number", read_only=True, default=None)
    # Nomes para exibição, para as telas da agenda não precisarem de consultas extras.
    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    # Permite ao escritório ligar ou mandar mensagem ao cliente direto da agenda.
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
            "address",
            "address_summary",
            "address_reference",
            "work_order",
            "work_order_number",
            "starts_at",
            "ends_at",
            "status",
            "price",
            "notes",
            "confirmed_at",
            "cancelled_at",
            "cancellation_reason",
            "confirmation_requested_at",
            "en_route_at",
            "started_at",
            "created_at",
        ]
        read_only_fields = [
            "ends_at",
            "status",
            "price",
            "confirmed_at",
            "cancelled_at",
            "cancellation_reason",
            "confirmation_requested_at",
            "en_route_at",
            "started_at",
            "created_at",
        ]

    def validate(self, attrs):
        instance = self.instance
        if instance is not None and instance.status not in (AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED):
            raise serializers.ValidationError(
                "Visitas concluídas, canceladas ou sem cliente no local não podem ser alteradas."
            )

        # Reconfere o horário só quando muda algo que o afeta, para editar as observações
        # não falhar depois que o expediente mudou.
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

        customer = attrs.get("customer", getattr(instance, "customer", None))
        work_order = attrs.get("work_order", getattr(instance, "work_order", None))
        if work_order is not None:
            if work_order.customer_id != customer.pk:
                raise serializers.ValidationError({"work_order": "Esta OS é de outro cliente."})
            linking = "work_order" in attrs and work_order != getattr(instance, "work_order", None)
            if linking and work_order.is_closed:
                raise serializers.ValidationError({"work_order": "OS concluída ou cancelada não recebe novas visitas."})
        return resolve_address(attrs, instance, fallback=work_order.address if work_order else None)


class AppointmentViewSet(
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Agenda. Sem exclusão: use a ação `cancel`, para o histórico ficar guardado.

    Filtros: `date_from` / `date_to` (AAAA-MM-DD, inclusivos, no fuso da empresa),
    `professional`, `customer`, `work_order`, `status`; `ordering=-starts_at` para os mais recentes primeiro.
    """

    queryset = Appointment.objects.select_related("customer", "professional", "service", "address", "work_order")
    serializer_class = AppointmentSerializer
    tenant_permissions = {"read": VIEW, "write": MANAGE}

    def get_queryset(self):
        queryset = super().get_queryset()
        request = self.request
        start, end = requested_period(request)
        if start:
            queryset = queryset.filter(starts_at__gte=start)
        if end:
            queryset = queryset.filter(starts_at__lt=end)
        if professional := uuid_param(request, "professional"):
            queryset = queryset.filter(professional_id=professional)
        if customer := uuid_param(request, "customer"):
            queryset = queryset.filter(customer_id=customer)
        if work_order := uuid_param(request, "work_order"):
            queryset = queryset.filter(work_order_id=work_order)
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
        # Trava a linha até o fim da requisição (ATOMIC_REQUESTS): duas mudanças de situação
        # simultâneas no mesmo horário não podem ambas partir da situação antiga.
        appointment = Appointment.objects.select_for_update().get(pk=self.get_object().pk)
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

    @action(detail=False, methods=["get"])
    def confirmations(self, request):
        """Horários em aberto de um dia (`?date=`, padrão: amanhã) com o link de confirmação
        de cada uma, para o escritório enviar pelo WhatsApp. O link permite cancelar, então
        exige a permissão de gerenciar a agenda, não só a de ver."""
        if not role_has_permission(request.membership.role, MANAGE):
            raise PermissionDenied("Seu papel não permite enviar confirmações.")
        tz = request.tenant.tzinfo
        day = date_param(request, "date") or (timezone.now().astimezone(tz).date() + timedelta(days=1))
        start = start_of_day(day, tz)
        appointments = (
            self.get_queryset()
            .filter(status__in=OPEN_STATUSES, starts_at__gte=start, starts_at__lt=start + timedelta(days=1))
            .order_by("starts_at")
        )
        rows = [
            {
                **AppointmentSerializer(a, context=self.get_serializer_context()).data,
                "confirmation_url": confirmation_url(a),
            }
            for a in appointments
        ]
        return Response({"date": day, "results": rows})

    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        return self._transition(AppointmentStatus.CONFIRMED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        return self._transition(AppointmentStatus.CANCELLED, reason=str(request.data.get("reason", ""))[:200])

    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        return self._transition(AppointmentStatus.COMPLETED)

    @action(detail=True, methods=["post"], url_path="en-route")
    def en_route(self, request, pk=None):
        """O técnico saiu para o local. O aviso ao cliente sai do WhatsApp do próprio técnico (link `wa.me`)."""
        appointment = Appointment.objects.select_for_update().get(pk=self.get_object().pk)
        appointment.mark_en_route()
        appointment.save(update_fields=["en_route_at", "updated_at"])
        record("scheduling.appointment_en_route", target=appointment, request=request)
        return Response(self.get_serializer(appointment).data)

    @action(detail=True, methods=["post"])
    def start(self, request, pk=None):
        """O técnico começou o serviço no local; a OS da visita, se aberta ou pausada, entra em execução."""
        appointment = Appointment.objects.select_for_update().get(pk=self.get_object().pk)
        appointment.start()
        appointment.save(update_fields=["started_at", "updated_at"])
        record("scheduling.appointment_started", target=appointment, request=request)
        if appointment.work_order is not None:
            previous = start_for_visit(appointment.work_order, actor=request.user)
            if previous is not None:
                record(
                    "work_orders.work_order_in_progress",
                    target=appointment.work_order,
                    changes={"from": previous, "to": WorkOrderStatus.IN_PROGRESS, "via": "visit"},
                    request=request,
                )
        return Response(self.get_serializer(appointment).data)

    @action(detail=True, methods=["post"], url_path="no-show")
    def no_show(self, request, pk=None):
        return self._transition(AppointmentStatus.NO_SHOW)


def _service_and_professionals(request):
    """O `service` ativo e os profissionais a consultar (todos, ou só `professional`)."""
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
    """Horários livres: `?service=<id>&date=AAAA-MM-DD[&professional=<id>][&exclude=<id do horário>]`.

    `exclude` permite que a remarcação ofereça horários que encostam no próprio horário movido.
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
    """Primeiro horário livre: `?service=<id>[&from=AAAA-MM-DD][&professional=<id>]`.

    Procura até `NEXT_SLOT_SEARCH_DAYS` dias a partir de `from` (padrão: hoje, no fuso da
    empresa). Responde `{"slot": null}` quando não há nada livre nesse período.
    """

    tenant_permissions = {"read": VIEW}

    def get(self, request):
        tenant = request.tenant
        service, professionals = _service_and_professionals(request)
        today = timezone.now().astimezone(tenant.tzinfo).date()
        from_day = max(date_param(request, "from") or today, today)

        slot = next_slot(tenant=tenant, service=service, from_day=from_day, professionals=professionals)
        return Response({"slot": slot, "searched_days": NEXT_SLOT_SEARCH_DAYS})
