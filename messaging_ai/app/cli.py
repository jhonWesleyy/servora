"""Comandos operacionais.

uv run python -m app.cli create-channel-account --tenant-id <uuid> --name "Escritório" [--outbound-url <url>]
"""

import argparse
import asyncio
import secrets
import uuid

from app.channels.models import Channel, ChannelAccount
from app.config import get_settings
from app.db import SessionLocal, engine


async def create_channel_account(
    tenant_id: uuid.UUID, channel: str, name: str, external_account_id: str | None, outbound_url: str | None
):
    account = ChannelAccount(
        tenant_id=tenant_id,
        channel=channel,
        name=name,
        external_account_id=external_account_id,
        outbound_url=outbound_url,
        webhook_key=secrets.token_urlsafe(24),
        webhook_secret=secrets.token_urlsafe(32),
    )
    async with SessionLocal() as session:
        session.add(account)
        await session.commit()
    await engine.dispose()

    print(f"Conta criada: {account.id}")
    print(f"Webhook URL:  {get_settings().public_base_url}/webhooks/{account.webhook_key}")
    print(f"Segredo HMAC: {account.webhook_secret}  (guarde agora; fica criptografado no banco)")


def main():
    parser = argparse.ArgumentParser(prog="app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create-channel-account")
    create.add_argument("--tenant-id", type=uuid.UUID, required=True, help="ID do tenant no Django Core")
    create.add_argument("--channel", choices=[c.value for c in Channel], default=Channel.GENERIC)
    create.add_argument("--name", required=True)
    create.add_argument("--external-account-id")
    create.add_argument("--outbound-url", help="Canal genérico: para onde entregar as mensagens de saída")
    args = parser.parse_args()

    if args.command == "create-channel-account":
        asyncio.run(
            create_channel_account(args.tenant_id, args.channel, args.name, args.external_account_id, args.outbound_url)
        )


if __name__ == "__main__":
    main()
