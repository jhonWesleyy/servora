import logging
import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from emails.services import deliver_due, purge_old

logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = "Envia os e-mails da fila que estão na vez (novas tentativas de falhas anteriores) e apaga os antigos."

    def add_arguments(self, parser):
        parser.add_argument("--loop", action="store_true", help="Continua rodando, conferindo a fila a cada intervalo.")
        parser.add_argument("--interval", type=int, default=30, help="Segundos entre as conferências (com --loop).")

    def handle(self, *args, loop=False, interval=30, **options):
        if not loop:
            self.run_once(verbose=True)
            return
        while True:
            # Processo longo: uma conexão que o Postgres derrubou (reinício, rede) é trocada por outra
            # em vez de falhar todas as rodadas seguintes.
            close_old_connections()
            try:
                self.run_once(verbose=False)
            except Exception:
                # Uma rodada que falha não pode parar o envio: os e-mails continuam na fila para a próxima.
                logger.exception("Falha ao processar a fila de e-mails; tentando de novo em %ss", interval)
            time.sleep(interval)

    def run_once(self, *, verbose: bool) -> None:
        counts = deliver_due()
        purged = purge_old()
        if verbose or any(counts.values()) or purged:
            self.stdout.write(
                f"Enviados: {counts['sent']}, a tentar de novo: {counts['retrying']}, "
                f"falharam: {counts['failed']}, apagados da fila: {purged}"
            )
