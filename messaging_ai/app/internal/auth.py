"""Autenticação da API interna (`/internal/v1/`): só outros serviços do AtendePro.

Usa o mesmo token compartilhado do Core (`INTERNAL_SERVICE_TOKEN`). Quem chama informa
`tenant_id` explicitamente; toda consulta daqui filtra por ele.
"""

import hmac
from typing import Annotated

from fastapi import Depends, Header, HTTPException

from app.config import get_settings


def require_service_token(authorization: Annotated[str, Header()] = "") -> None:
    scheme, _, token = authorization.partition(" ")
    expected = get_settings().internal_service_token
    if not (expected and scheme == "Bearer" and hmac.compare_digest(token, expected)):
        raise HTTPException(status_code=403, detail="Token de serviço inválido.")


ServiceAuth = Depends(require_service_token)
