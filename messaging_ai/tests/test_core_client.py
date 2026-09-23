import json
import uuid

import httpx
import pytest

from app.core_client import CoreClient, CoreError, build_core_http


def client_with(handler):
    return CoreClient(
        build_core_http("http://core", "token-de-teste", timeout=1, transport=httpx.MockTransport(handler))
    )


async def test_resolve_customer_follows_the_contract():
    tenant_id, customer_id = uuid.uuid4(), uuid.uuid4()

    def handler(request):
        assert request.url.path == "/internal/v1/customers/resolve/"
        assert request.headers["Authorization"] == "Bearer token-de-teste"
        assert json.loads(request.content) == {
            "tenant_id": str(tenant_id),
            "phone": "5511987654321",
            "name": "",
            "channel": "generic",
        }
        return httpx.Response(201, json={"customer_id": str(customer_id), "created": True, "status": "lead"})

    resolved = await client_with(handler).resolve_customer(
        tenant_id=tenant_id, phone="5511987654321", name=None, channel="generic"
    )
    assert (resolved.customer_id, resolved.created) == (customer_id, True)


@pytest.mark.parametrize(
    "handler",
    [
        lambda request: httpx.Response(500),
        lambda request: httpx.Response(403, json={"detail": "no"}),
        lambda request: httpx.Response(200, json={"unexpected": True}),
    ],
)
async def test_failures_become_core_error(handler):
    with pytest.raises(CoreError):
        await client_with(handler).resolve_customer(tenant_id=uuid.uuid4(), phone="1", name=None, channel="generic")


async def test_network_error_becomes_core_error():
    def handler(request):
        raise httpx.ConnectError("refused")

    with pytest.raises(CoreError):
        await client_with(handler).resolve_customer(tenant_id=uuid.uuid4(), phone="1", name=None, channel="generic")
