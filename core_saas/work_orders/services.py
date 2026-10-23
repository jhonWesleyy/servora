from django.db import transaction

from tenants.sequences import next_number
from work_orders.models import WorkOrder, WorkOrderHistory, WorkOrderItem, WorkOrderStatus

SEQUENCE_KEY = "work_order"


def log_status(work_order, from_status, to_status, *, actor=None, note=""):
    return WorkOrderHistory.objects.create(
        tenant=work_order.tenant,
        work_order=work_order,
        from_status=from_status,
        to_status=to_status,
        note=note,
        actor=actor,
    )


def create_from_quote(quote, *, actor=None):
    """Abre uma OS copiando cliente, itens e desconto do orçamento aprovado."""
    with transaction.atomic():
        work_order = WorkOrder(
            tenant=quote.tenant,
            number=next_number(quote.tenant, SEQUENCE_KEY),
            customer=quote.customer,
            address=quote.address,
            quote=quote,
            notes=quote.notes,
            discount=quote.discount,
        )
        items = [
            WorkOrderItem(
                tenant=quote.tenant,
                service=item.service,
                description=item.description,
                quantity=item.quantity,
                unit_price=item.unit_price,
                position=item.position,
            )
            for item in quote.items.all()
        ]
        work_order.recalculate(items)
        work_order.save()
        for item in items:
            item.work_order = work_order
        WorkOrderItem.objects.bulk_create(items)
        log_status(
            work_order, "", WorkOrderStatus.OPEN, actor=actor, note=f"Criada a partir do orçamento #{quote.number}"
        )
    return work_order


def start_for_visit(work_order, *, actor=None):
    """Põe a OS em execução quando o técnico inicia uma visita dela (aberta ou pausada).

    Devolve a situação anterior, ou None se a OS já estava em execução ou fechada.
    """
    work_order = WorkOrder.objects.select_for_update().get(pk=work_order.pk)
    if work_order.status not in (WorkOrderStatus.OPEN, WorkOrderStatus.ON_HOLD):
        return None
    previous = work_order.status
    work_order.transition_to(WorkOrderStatus.IN_PROGRESS)
    work_order.save()
    log_status(work_order, previous, WorkOrderStatus.IN_PROGRESS, actor=actor, note="Visita iniciada no local")
    return previous
