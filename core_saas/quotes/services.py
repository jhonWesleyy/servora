from crm.models import CustomerStatus


def promote_lead(quote) -> bool:
    """Orçamento aprovado transforma o lead em cliente. Devolve se houve a promoção."""
    customer = quote.customer
    if customer.status != CustomerStatus.LEAD:
        return False
    customer.status = CustomerStatus.ACTIVE
    customer.save(update_fields=["status", "updated_at"])
    return True
