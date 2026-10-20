from django.urls import path

from conversations.api import (
    ConversationDetailView,
    ConversationListView,
    ReadView,
    ReplyView,
    StatusView,
    UnreadCountView,
)

urlpatterns = [
    path("", ConversationListView.as_view(), name="conversation-list"),
    path("unread-count/", UnreadCountView.as_view(), name="conversation-unread-count"),
    path("<uuid:conversation_id>/", ConversationDetailView.as_view(), name="conversation-detail"),
    path("<uuid:conversation_id>/messages/", ReplyView.as_view(), name="conversation-reply"),
    path("<uuid:conversation_id>/read/", ReadView.as_view(), name="conversation-read"),
    path("<uuid:conversation_id>/status/", StatusView.as_view(), name="conversation-status"),
]
