"""Cria uma barbearia de demonstração para o desenvolvimento local: `uv run python manage.py seed_demo`.

Idempotente: rodar de novo recria a agenda de demonstração de hoje e amanhã.
"""

from datetime import datetime, time, timedelta
from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from crm.models import Customer, CustomerStatus
from identity.models import Membership, User
from permissions.roles import Role
from scheduling.models import Appointment, Professional, Service, TimeOff, WorkingHours
from tenants.models import Tenant

DEMO_EMAIL = "demo@atendepro.local"
DEMO_PASSWORD = "demo-atendepro"
# Login da recepção com o papel `staff`, para ver o que quem não é administrador pode fazer.
STAFF_EMAIL = "equipe@atendepro.local"


class Command(BaseCommand):
    help = "Create a demo tenant, owner login, professionals, services, customers and appointments (DEBUG only)."

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("seed_demo only runs with DJANGO_DEBUG=true.")
        with transaction.atomic():
            tenant = self._seed()
        self.stdout.write(self.style.SUCCESS(f"Demo pronta: {tenant.name}"))
        self.stdout.write(f"Proprietário: {DEMO_EMAIL} / {DEMO_PASSWORD}")
        self.stdout.write(f"Equipe:       {STAFF_EMAIL} / {DEMO_PASSWORD}")

    def _seed(self):
        tenant, _ = Tenant.objects.get_or_create(
            slug="barbearia-demo", defaults={"name": "Barbearia Demo", "settings": {"accent_color": "#2E5C8A"}}
        )
        user = User.objects.filter(email=DEMO_EMAIL).first()
        if user is None:
            user = User.objects.create_user(DEMO_EMAIL, DEMO_PASSWORD, full_name="Recepção Demo")
        Membership.objects.get_or_create(tenant=tenant, user=user, defaults={"role": Role.OWNER})
        staff = User.objects.filter(email=STAFF_EMAIL).first()
        if staff is None:
            staff = User.objects.create_user(STAFF_EMAIL, DEMO_PASSWORD, full_name="Equipe Demo")
        Membership.objects.get_or_create(tenant=tenant, user=staff, defaults={"role": Role.STAFF})

        services = {}
        for name, minutes, price in [("Corte", 30, "50.00"), ("Barba", 20, "35.00"), ("Corte e barba", 50, "80.00")]:
            services[name], _ = Service.objects.get_or_create(
                tenant=tenant, name=name, defaults={"duration_minutes": minutes, "price": Decimal(price)}
            )

        # Expedientes diferentes de propósito, para a agenda mostrar o de cada um.
        shifts = {
            "Carlos": [(time(9), time(12)), (time(13), time(19))],
            "Rafael": [(time(9), time(12)), (time(13), time(19))],
            "Bruno": [(time(10), time(14)), (time(15), time(20))],
        }
        professionals = []
        for name, windows in shifts.items():
            pro, _ = Professional.objects.get_or_create(tenant=tenant, name=name)
            pro.services.set(services.values())
            WorkingHours.objects.filter(professional=pro).delete()
            for weekday in range(6):  # segunda a sábado
                for start, end in windows:
                    WorkingHours.objects.create(
                        tenant=tenant, professional=pro, weekday=weekday, start_time=start, end_time=end
                    )
            professionals.append(pro)

        customers = []
        for full_name, phone in [
            ("Ana Souza", "5511987650001"),
            ("João Pereira", "5511987650002"),
            ("Marcos Lima", "5511987650003"),
            ("Pedro Alves", "5511987650004"),
            ("Lucas Rocha", "5511987650005"),
        ]:
            customer, _ = Customer.objects.get_or_create(
                tenant=tenant, phone=phone, defaults={"full_name": full_name, "status": CustomerStatus.ACTIVE}
            )
            customers.append(customer)

        today = timezone.localdate(timezone=tenant.tzinfo)
        days = [today, today + timedelta(days=1)]
        Appointment.objects.filter(tenant=tenant, starts_at__date__in=days).delete()
        TimeOff.objects.filter(tenant=tenant, starts_at__date__in=days).delete()
        plan = [
            (0, "Corte", 0, time(9, 0)),
            (0, "Barba", 1, time(10, 0)),
            (0, "Corte e barba", 2, time(14, 0)),
            (1, "Corte", 3, time(9, 30)),
            (1, "Corte e barba", 4, time(11, 0)),
            (1, "Barba", 0, time(16, 30)),
            (2, "Corte", 1, time(13, 0)),
            (2, "Corte", 2, time(15, 0)),
        ]
        for day in days:
            if day.weekday() == 6:
                continue
            for pro_index, service_name, customer_index, start in plan:
                service = services[service_name]
                starts_at = datetime.combine(day, start, tzinfo=tenant.tzinfo)
                Appointment.objects.create(
                    tenant=tenant,
                    customer=customers[customer_index],
                    professional=professionals[pro_index],
                    service=service,
                    starts_at=starts_at,
                    ends_at=starts_at + timedelta(minutes=service.duration_minutes),
                    price=service.price,
                )
            TimeOff.objects.create(
                tenant=tenant,
                professional=professionals[2],
                starts_at=datetime.combine(day, time(17), tzinfo=tenant.tzinfo),
                ends_at=datetime.combine(day, time(18), tzinfo=tenant.tzinfo),
                reason="Consulta médica",
            )
        return tenant
