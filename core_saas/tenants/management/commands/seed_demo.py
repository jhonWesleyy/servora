"""Cria uma empresa de climatização de demonstração para o desenvolvimento local:
`uv run python manage.py seed_demo`.

Idempotente: rodar de novo recria as visitas de hoje e amanhã; orçamentos e OS de
demonstração são criados uma vez só.
"""

from datetime import datetime, time, timedelta
from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from crm.addresses import primary_address, save_address
from crm.models import Address, Customer, CustomerStatus, State
from identity.models import Membership, User
from permissions.roles import Role
from quotes.approvals import approval_url
from quotes.models import Quote, QuoteItem, QuoteStatus
from scheduling.models import Appointment, Professional, Service, TimeOff, WorkingHours
from tenants.models import Segment, Tenant
from tenants.sequences import next_number
from work_orders.models import WorkOrder
from work_orders.services import create_from_quote

DEMO_EMAIL = "demo@atendepro.local"
DEMO_PASSWORD = "demo-atendepro"
# Login do escritório com o papel `staff`, para ver o que quem não é administrador pode fazer.
STAFF_EMAIL = "equipe@atendepro.local"
# Login do técnico Carlos Mendes (papel `staff` ligado ao técnico): abre direto na tela "Hoje".
TECHNICIAN_EMAIL = "tecnico@atendepro.local"

# Serviço: (duração em minutos, preço).
SERVICES = {
    "Visita técnica e diagnóstico": (60, "120.00"),
    "Limpeza e higienização de split": (90, "220.00"),
    "Manutenção preventiva": (60, "180.00"),
    "Instalação de split até 12.000 BTUs": (180, "650.00"),
    "Recarga de gás": (60, "300.00"),
}

# Expedientes diferentes de propósito, para a agenda mostrar o de cada técnico.
SHIFTS = {
    "Carlos Mendes": [(time(8), time(12)), (time(13), time(18))],
    "Rafael Costa": [(time(8), time(12)), (time(13), time(18))],
    "Bruno Teixeira": [(time(9), time(13)), (time(14), time(19))],
}

# Clientes residenciais e comerciais: (nome, telefone, situação).
CUSTOMERS = [
    ("Ana Souza", "5511987650001", CustomerStatus.ACTIVE),
    ("Condomínio Jardim Paulista", "5511987650002", CustomerStatus.LEAD),
    ("Padaria Bela Vista", "5511987650003", CustomerStatus.ACTIVE),
    ("João Pereira", "5511987650004", CustomerStatus.ACTIVE),
    ("Clínica Odontológica Sorriso", "5511987650005", CustomerStatus.ACTIVE),
]

# Endereços por cliente (o primeiro é o principal):
# (nome do local, CEP, rua, número, complemento, bairro, referência).
ADDRESSES = [
    [
        ("Apartamento", "05407002", "Rua Cardeal Arcoverde", "1200", "apto 54", "Pinheiros", "Portaria 24h."),
        ("Escritório", "04551060", "Rua Funchal", "300", "sala 82", "Vila Olímpia", ""),
    ],
    [
        (
            "",
            "01424001",
            "Alameda Lorena",
            "800",
            "",
            "Jardim Paulista",
            "Falar com o zelador; entrada de serviço pela lateral.",
        )
    ],
    [("Loja", "01327000", "Rua Treze de Maio", "450", "", "Bela Vista", "Carga e descarga só até 10h.")],
    [("Casa", "04036000", "Rua Domingos de Morais", "2100", "casa 2", "Vila Mariana", "")],
    [("", "01310200", "Avenida Paulista", "1500", "conj. 1203", "Bela Vista", "Cadastro na recepção com documento.")],
]

# Visitas de cada dia: (técnico, serviço, cliente, início).
VISITS = [
    (0, "Instalação de split até 12.000 BTUs", 3, time(8, 0)),
    (0, "Limpeza e higienização de split", 0, time(14, 0)),
    (1, "Manutenção preventiva", 2, time(8, 30)),
    (1, "Recarga de gás", 4, time(10, 0)),
    (1, "Visita técnica e diagnóstico", 1, time(15, 0)),
    (2, "Limpeza e higienização de split", 4, time(9, 30)),
    (2, "Manutenção preventiva", 2, time(14, 0)),
]


class Command(BaseCommand):
    help = "Create a demo HVAC company, owner login, technicians, services, customers, visits and quotes (DEBUG only)."

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("seed_demo only runs with DJANGO_DEBUG=true.")
        with transaction.atomic():
            tenant, sent_quote = self._seed()
        self.stdout.write(self.style.SUCCESS(f"Demo pronta: {tenant.name}"))
        self.stdout.write(f"Proprietário: {DEMO_EMAIL} / {DEMO_PASSWORD}")
        self.stdout.write(f"Equipe:       {STAFF_EMAIL} / {DEMO_PASSWORD}")
        self.stdout.write(f"Técnico:      {TECHNICIAN_EMAIL} / {DEMO_PASSWORD}")
        if sent_quote is not None and sent_quote.status == QuoteStatus.SENT:
            self.stdout.write(f"Orçamento #{sent_quote.number} esperando o cliente: {approval_url(sent_quote)}")

    def _seed(self):
        tenant, _ = Tenant.objects.get_or_create(
            slug="clima-demo",
            defaults={
                "name": "Clima Demo Climatização",
                "segment": Segment.HVAC,
                "settings": {"accent_color": "#1F6F8B"},
            },
        )
        owner = self._user(DEMO_EMAIL, "Escritório Demo")
        Membership.objects.get_or_create(tenant=tenant, user=owner, defaults={"role": Role.OWNER})
        staff = self._user(STAFF_EMAIL, "Equipe Demo")
        Membership.objects.get_or_create(tenant=tenant, user=staff, defaults={"role": Role.STAFF})

        services = {}
        for name, (minutes, price) in SERVICES.items():
            services[name], _ = Service.objects.get_or_create(
                tenant=tenant, name=name, defaults={"duration_minutes": minutes, "price": Decimal(price)}
            )

        technicians = []
        for name, windows in SHIFTS.items():
            technician, _ = Professional.objects.get_or_create(tenant=tenant, name=name)
            technician.services.set(services.values())
            WorkingHours.objects.filter(professional=technician).delete()
            for weekday in range(6):  # segunda a sábado
                for start, end in windows:
                    WorkingHours.objects.create(
                        tenant=tenant, professional=technician, weekday=weekday, start_time=start, end_time=end
                    )
            technicians.append(technician)
        technician_user = self._user(TECHNICIAN_EMAIL, "Carlos Mendes")
        technician_access, _ = Membership.objects.get_or_create(
            tenant=tenant, user=technician_user, defaults={"role": Role.STAFF}
        )
        if technicians[0].membership_id is None:
            technicians[0].membership = technician_access
            technicians[0].save(update_fields=["membership", "updated_at"])

        customers = []
        for full_name, phone, status in CUSTOMERS:
            customer, _ = Customer.objects.get_or_create(
                tenant=tenant, phone=phone, defaults={"full_name": full_name, "status": status}
            )
            customers.append(customer)
        for customer, addresses in zip(customers, ADDRESSES, strict=True):
            self._addresses(tenant, customer, addresses)

        waiting = self._documents(tenant, services, customers)
        self._visits(tenant, technicians, services, customers)
        return tenant, waiting

    def _addresses(self, tenant, customer, addresses):
        for label, postal_code, street, number, complement, neighborhood, reference in addresses:
            if not Address.objects.filter(customer=customer, street=street).exists():
                save_address(
                    Address(
                        tenant=tenant,
                        customer=customer,
                        label=label,
                        postal_code=postal_code,
                        street=street,
                        number=number,
                        complement=complement,
                        neighborhood=neighborhood,
                        city="São Paulo",
                        state=State.SP,
                        reference=reference,
                    )
                )

    def _user(self, email, full_name):
        user = User.objects.filter(email=email).first()
        if user is None:
            user = User.objects.create_user(email, DEMO_PASSWORD, full_name=full_name)
        return user

    def _visits(self, tenant, technicians, services, customers):
        today = timezone.localdate(timezone=tenant.tzinfo)
        days = [today, today + timedelta(days=1)]
        Appointment.objects.filter(tenant=tenant, starts_at__date__in=days).delete()
        # As manutenções da padaria executam a OS que veio do orçamento aprovado.
        bakery_order = WorkOrder.objects.filter(tenant=tenant, customer=customers[2]).first()
        TimeOff.objects.filter(tenant=tenant, starts_at__date__in=days).delete()
        for day in days:
            if day.weekday() == 6:
                continue
            for technician_index, service_name, customer_index, start in VISITS:
                service = services[service_name]
                starts_at = datetime.combine(day, start, tzinfo=tenant.tzinfo)
                customer = customers[customer_index]
                linked = customer_index == 2 and service_name == "Manutenção preventiva"
                Appointment.objects.create(
                    tenant=tenant,
                    customer=customer,
                    address=primary_address(customer),
                    work_order=bakery_order if linked else None,
                    professional=technicians[technician_index],
                    service=service,
                    starts_at=starts_at,
                    ends_at=starts_at + timedelta(minutes=service.duration_minutes),
                    price=service.price,
                )
            TimeOff.objects.create(
                tenant=tenant,
                professional=technicians[2],
                starts_at=datetime.combine(day, time(17), tzinfo=tenant.tzinfo),
                ends_at=datetime.combine(day, time(18), tzinfo=tenant.tzinfo),
                reason="Curso de atualização técnica",
            )

    def _documents(self, tenant, services, customers):
        """Um orçamento esperando o cliente (para testar o link de aprovação) e outro que já virou OS."""
        # Documentos de uma demo anterior aos endereços ganham o endereço principal do cliente.
        for customer in customers:
            for model in (Quote, WorkOrder):
                model.objects.filter(tenant=tenant, customer=customer, address=None).update(
                    address=primary_address(customer)
                )
        if Quote.objects.filter(tenant=tenant).exists():
            return Quote.objects.filter(tenant=tenant, status=QuoteStatus.SENT).order_by("number").first()
        today = timezone.localdate(timezone=tenant.tzinfo)
        waiting = self._quote(
            tenant,
            customers[1],
            [
                (services["Instalação de split até 12.000 BTUs"], 3),
                (None, 3, "Suporte e kit de instalação", "120.00"),
            ],
            notes="Instalação nos apartamentos 41, 52 e 63. Material elétrico por conta do condomínio.",
            valid_until=today + timedelta(days=15),
        )
        waiting.transition_to(QuoteStatus.SENT)
        waiting.save()

        done = self._quote(
            tenant,
            customers[2],
            [(services["Manutenção preventiva"], 4), (services["Recarga de gás"], 1)],
            notes="Plano de manutenção das 4 máquinas do salão e da cozinha.",
            valid_until=today + timedelta(days=15),
        )
        for status in (QuoteStatus.SENT, QuoteStatus.APPROVED, QuoteStatus.CONVERTED):
            done.transition_to(status)
            done.save()
        create_from_quote(done)
        return waiting

    def _quote(self, tenant, customer, lines, *, notes, valid_until):
        quote = Quote(
            tenant=tenant,
            number=next_number(tenant, "quote"),
            customer=customer,
            address=primary_address(customer),
            notes=notes,
            valid_until=valid_until,
        )
        items = []
        for position, line in enumerate(lines):
            if line[0] is not None:
                service, quantity = line
                description, unit_price = service.name, service.price
            else:
                _, quantity, description, unit_price = line
                service, unit_price = None, Decimal(unit_price)
            items.append(
                QuoteItem(
                    tenant=tenant,
                    service=service,
                    description=description,
                    quantity=Decimal(quantity),
                    unit_price=unit_price,
                    position=position,
                )
            )
        quote.recalculate(items)
        quote.save()
        for item in items:
            item.quote = quote
        QuoteItem.objects.bulk_create(items)
        return quote
