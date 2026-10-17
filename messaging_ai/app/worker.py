"""Worker de tarefas em segundo plano (arq + Redis).

Rodar: `uv run arq app.worker.WorkerSettings`

- `request_confirmations_job` (a cada 10 min): pede ao Core os horários que precisam de
  confirmação e põe as mensagens na fila de saída.
- `deliver_outbox_job` (a cada 20 s): entrega o que está na fila, com retentativas.

As tarefas periódicas do arq são únicas por horário: com vários workers, cada rodada
executa uma vez só. E mesmo que duas rodassem juntas, o Core e a fila travam as linhas
que cada uma pega (`skip_locked`), então nada é pedido ou entregue em dobro.
"""

from dataclasses import asdict

import httpx
from arq import cron
from arq.connections import RedisSettings

from app.automations.confirmations import request_confirmations
from app.config import get_settings
from app.core_client import CoreClient, build_core_http
from app.db import SessionLocal, engine
from app.delivery.service import deliver_due


async def startup(ctx: dict) -> None:
    settings = get_settings()
    ctx["core_http"] = build_core_http(
        settings.core_api_url, settings.internal_service_token, settings.core_timeout_seconds
    )
    ctx["delivery_http"] = httpx.AsyncClient(timeout=settings.delivery_timeout_seconds)


async def shutdown(ctx: dict) -> None:
    await ctx["core_http"].aclose()
    await ctx["delivery_http"].aclose()
    await engine.dispose()


async def request_confirmations_job(ctx: dict) -> dict:
    async with SessionLocal() as session:
        return asdict(await request_confirmations(session, CoreClient(ctx["core_http"])))


async def deliver_outbox_job(ctx: dict) -> dict:
    async with SessionLocal() as session:
        return asdict(await deliver_due(session, ctx["delivery_http"]))


class WorkerSettings:
    on_startup = startup
    on_shutdown = shutdown
    cron_jobs = [
        cron(request_confirmations_job, minute=set(range(0, 60, 10)), run_at_startup=True),
        cron(deliver_outbox_job, second={0, 20, 40}),
    ]
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url or "redis://localhost:6379/0")
