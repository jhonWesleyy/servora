from app.channels.base import ChannelAdapter
from app.channels.generic import GenericAdapter
from app.channels.models import Channel

# Os adaptadores de WhatsApp e Instagram chegam na fase 3.
ADAPTERS: dict[str, ChannelAdapter] = {
    Channel.GENERIC: GenericAdapter(),
}


def get_adapter(channel: str) -> ChannelAdapter | None:
    return ADAPTERS.get(channel)
