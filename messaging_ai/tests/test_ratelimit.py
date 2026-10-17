"""Limite de requisições nos webhooks (contadores no Redis, falha aberta)."""

from redis.exceptions import ConnectionError as RedisConnectionError

from app.main import app
from app.ratelimit import RateLimiter
from tests.test_webhooks import message_event, post


class FakeRedis:
    def __init__(self, broken=False):
        self.counts: dict[str, int] = {}
        self.broken = broken

    async def incr(self, name):
        if self.broken:
            raise RedisConnectionError("down")
        self.counts[name] = self.counts.get(name, 0) + 1
        return self.counts[name]

    async def expire(self, name, time):
        return True


async def test_limit_per_key():
    limiter = RateLimiter(FakeRedis(), limit_per_minute=2)  # pyright: ignore[reportArgumentType]
    assert [await limiter.allow("a") for _ in range(3)] == [True, True, False]
    assert await limiter.allow("b") is True


async def test_redis_down_lets_requests_through():
    limiter = RateLimiter(FakeRedis(broken=True), limit_per_minute=1)  # pyright: ignore[reportArgumentType]
    assert await limiter.allow("a") and await limiter.allow("a")


async def test_webhook_answers_429_over_the_limit(client, account):
    previous = app.state.webhook_limiter
    app.state.webhook_limiter = RateLimiter(FakeRedis(), limit_per_minute=1)  # pyright: ignore[reportArgumentType]
    try:
        assert (await post(client, account, message_event(event_id="e1", message_id="m1"))).status_code == 200
        assert (await post(client, account, message_event(event_id="e2", message_id="m2"))).status_code == 429
    finally:
        app.state.webhook_limiter = previous
