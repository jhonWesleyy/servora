import os

from cryptography.fernet import Fernet

# Must be set before `app` is imported: the engine is built from settings at import time.
os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+asyncpg://atendepro:atendepro@localhost:5432/atendepro_messaging_test"
)
os.environ["INTERNAL_SERVICE_TOKEN"] = "token-de-teste"
os.environ["ENCRYPTION_KEY"] = Fernet.generate_key().decode()

import hashlib  # noqa: E402
import hmac  # noqa: E402
import json  # noqa: E402
import uuid  # noqa: E402

import pytest  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.channels.models import Channel, ChannelAccount  # noqa: E402
from app.core_client import CoreError, ResolvedCustomer, get_core_client  # noqa: E402
from app.db import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base  # noqa: E402

SECRET = "segredo-do-canal"


@pytest.fixture(scope="session", autouse=True)
async def _schema():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    yield
    await engine.dispose()


@pytest.fixture(autouse=True)
async def _clean_tables():
    yield
    tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
    async with engine.begin() as conn:
        await conn.execute(text(f"TRUNCATE {tables} CASCADE"))


class FakeConfirmations:
    """Lado do Core usado pela automação de confirmação."""

    def __init__(self):
        self.due = []
        self.responses = []
        self.answer = "confirmed"  # ou uma exceção (ConfirmationClosed, CoreError) para lançar
        self.fail = False

    async def claim_due(self):
        if self.fail:
            raise CoreError("core down")
        due, self.due = self.due, []
        return due

    async def respond(self, **kwargs):
        self.responses.append(kwargs)
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


class FakeCore:
    def __init__(self):
        self.calls = []
        self.fail = False
        self.customer_id = uuid.uuid4()
        self.confirmations = FakeConfirmations()

    async def resolve_customer(self, **kwargs):
        self.calls.append(kwargs)
        if self.fail:
            raise CoreError("core down")
        return ResolvedCustomer(customer_id=self.customer_id, created=True)


@pytest.fixture
def core():
    fake = FakeCore()
    app.dependency_overrides[get_core_client] = lambda: fake
    yield fake
    app.dependency_overrides.clear()


@pytest.fixture
async def client(core):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


@pytest.fixture
async def session():
    async with SessionLocal() as s:
        yield s


@pytest.fixture
def make_account():
    async def make(channel=Channel.GENERIC, tenant_id=None, is_active=True, outbound_url=None):
        account = ChannelAccount(
            tenant_id=tenant_id or uuid.uuid4(),
            channel=channel,
            name="Escritório",
            webhook_key=uuid.uuid4().hex,
            webhook_secret=SECRET,
            is_active=is_active,
            outbound_url=outbound_url,
        )
        async with SessionLocal() as s:
            s.add(account)
            await s.commit()
        return account

    return make


@pytest.fixture
async def account(make_account):
    return await make_account()


def signed(payload: dict, secret: str = SECRET) -> tuple[bytes, dict]:
    body = json.dumps(payload).encode()
    signature = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return body, {"X-Signature": signature, "Content-Type": "application/json"}
