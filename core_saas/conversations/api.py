"""Chat interno: o painel lê e responde as conversas da empresa por aqui.

Estas views autenticam a pessoa, conferem empresa e permissão e repassam a chamada ao
serviço de Mensagens com o `tenant_id` da requisição (nunca um vindo do cliente). Na
volta, completam cada conversa com o cliente cadastrado no Core (dono do CRM).
"""

import uuid

from rest_framework import serializers, status
from rest_framework.exceptions import APIException, NotFound
from rest_framework.response import Response

from audit.services import record
from common.views import TenantAPIMixin
from crm.models import Customer
from integrations.messaging import MessagingNotFound, MessagingUnavailable, get_messaging_client

PERMISSIONS = {"read": "conversations.view", "write": "conversations.reply"}


class ConversationsUnavailable(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "O serviço de conversas não respondeu. Tente de novo em instantes."


class ConversationsView(TenantAPIMixin):
    tenant_permissions = PERMISSIONS

    def call(self, method, *args, **kwargs):
        """Chama o serviço de Mensagens traduzindo as falhas dele para respostas da API."""
        try:
            return getattr(get_messaging_client(), method)(self.request.tenant.id, *args, **kwargs)
        except MessagingNotFound:
            raise NotFound("Conversa não encontrada.") from None
        except MessagingUnavailable:
            raise ConversationsUnavailable() from None

    def with_customers(self, conversations):
        """Acrescenta `customer` ({id, name}) às conversas ligadas a um cliente desta empresa.

        A busca filtra pela empresa da requisição: um id de cliente de outra empresa não vira nome.
        """
        ids = {_as_uuid(c.get("customer_id")) for c in conversations} - {None}
        names = dict(Customer.objects.for_tenant(self.request.tenant).filter(pk__in=ids).values_list("pk", "full_name"))
        for conversation in conversations:
            name = names.get(_as_uuid(conversation.get("customer_id")))
            conversation["customer"] = {"id": conversation["customer_id"], "name": name} if name else None
        return conversations


def _as_uuid(value):
    try:
        return uuid.UUID(str(value)) if value else None
    except ValueError:
        return None


class ConversationListView(ConversationsView):
    """`?status=open|closed&q=&page=` → `{count, results}`, das mais recentes para as mais antigas."""

    def get(self, request):
        params = request.query_params
        try:
            page = max(int(params.get("page", 1)), 1)
        except ValueError:
            page = 1
        status_filter = params.get("status", "")
        data = self.call(
            "list_conversations",
            status=status_filter if status_filter in ("open", "closed") else "",
            q=params.get("q", "")[:100],
            page=page,
        )
        self.with_customers(data["results"])
        return Response(data)


class UnreadCountView(ConversationsView):
    """Quantas conversas abertas têm mensagem não lida (o número no menu)."""

    def get(self, request):
        return Response({"count": self.call("unread_count")})


class ConversationDetailView(ConversationsView):
    """A conversa e as últimas mensagens; `?before=<data ISO>` busca as mais antigas."""

    def get(self, request, conversation_id):
        data = self.call("conversation", conversation_id, before=request.query_params.get("before"))
        self.with_customers([data["conversation"]])
        return Response(data)


class ReplySerializer(serializers.Serializer):
    text = serializers.CharField(max_length=4000, trim_whitespace=True)


class ReplyView(ConversationsView):
    """Resposta da equipe; vai para a fila de saída do serviço de Mensagens."""

    def post(self, request, conversation_id):
        serializer = ReplySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user
        message = self.call(
            "reply",
            conversation_id,
            text=serializer.validated_data["text"],
            author_id=user.pk,
            author_name=user.full_name or user.email,
        )
        # Auditoria sem o texto: o conteúdo fica só na conversa (minimização, LGPD).
        record("conversations.reply_sent", changes={"conversation_id": str(conversation_id)}, request=request)
        return Response(message, status=status.HTTP_201_CREATED)


class ReadView(ConversationsView):
    def post(self, request, conversation_id):
        self.call("mark_read", conversation_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


class StatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=["open", "closed"])


class StatusView(ConversationsView):
    """Encerra ou reabre a conversa."""

    def post(self, request, conversation_id):
        serializer = StatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        conversation = self.call("set_status", conversation_id, serializer.validated_data["status"])
        self.with_customers([conversation])
        return Response(conversation)
