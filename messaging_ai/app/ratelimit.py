"""Limite de requisições por chave, com contadores no Redis (janela de 1 minuto).

Se o Redis estiver fora, a requisição passa (falha aberta): perder o limite por alguns
minutos é melhor do que recusar webhooks legítimos e perder mensagens de clientes.
"""

import logging
import time

from redis.asyncio import Redis
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)


class RateLimiter:
    def __init__(self, redis: Redis | None, limit_per_minute: int):
        self._redis = redis
        self._limit = limit_per_minute

    async def allow(self, key: str) -> bool:
        if self._redis is None:
            return True
        bucket = f"ratelimit:{key}:{int(time.time() // 60)}"
        try:
            count = await self._redis.incr(bucket)
            if count == 1:
                await self._redis.expire(bucket, 120)
        except RedisError:
            logger.warning("Redis unavailable; rate limit skipped for %s", key)
            return True
        return count <= self._limit
