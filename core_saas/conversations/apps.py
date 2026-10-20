from django.apps import AppConfig


class ConversationsConfig(AppConfig):
    """Chat interno no painel. Sem modelos: as conversas pertencem ao serviço de Mensagens."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "conversations"
