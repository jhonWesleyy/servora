"""Datas no fuso da empresa.

Os "dias" da agenda (filtros, disponibilidade) são sempre os do fuso configurado
em `Tenant.timezone`, nunca os do servidor nem os do navegador.
"""

from datetime import datetime, time


def start_of_day(day, tz):
    """Meia-noite de `day` no fuso `tz`, como datetime com fuso."""
    return datetime.combine(day, time.min, tzinfo=tz)
