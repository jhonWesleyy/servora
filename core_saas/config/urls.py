from django.conf import settings
from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from identity.api import InvitationViewSet, MemberViewSet, MeView, ResendEmailConfirmationView
from identity.auth import (
    AcceptInvitationView,
    ConfirmEmailView,
    ForgotPasswordView,
    InvitationView,
    LoginView,
    LogoutView,
    RefreshView,
    ResetPasswordView,
)
from quotes.approvals import Decision as QuoteDecision
from quotes.public import PublicQuoteDecisionView, PublicQuoteView
from scheduling.confirmations import Response as ConfirmationResponse
from scheduling.public import PublicConfirmationView, PublicRespondView
from tenants.api import CurrentTenantView

router = DefaultRouter()
router.register("members", MemberViewSet, basename="member")
router.register("invitations", InvitationViewSet, basename="invitation")

api_v1 = [
    path("auth/login/", LoginView.as_view(), name="auth-login"),
    path("auth/refresh/", RefreshView.as_view(), name="auth-refresh"),
    path("auth/logout/", LogoutView.as_view(), name="auth-logout"),
    path("auth/invitations/<str:token>/", InvitationView.as_view(), name="auth-invitation"),
    path("auth/invitations/<str:token>/accept/", AcceptInvitationView.as_view(), name="auth-invitation-accept"),
    path("auth/email/confirm/<str:token>/", ConfirmEmailView.as_view(), name="auth-email-confirm"),
    path("auth/password/forgot/", ForgotPasswordView.as_view(), name="auth-password-forgot"),
    path("auth/password/reset/<str:token>/", ResetPasswordView.as_view(), name="auth-password-reset"),
    # Cliente final, sem login: confirmar ou cancelar a visita, aprovar ou recusar o orçamento.
    path("public/appointments/<str:token>/", PublicConfirmationView.as_view(), name="public-appointment"),
    path(
        "public/appointments/<str:token>/confirm/",
        PublicRespondView.as_view(response_kind=ConfirmationResponse.CONFIRM),
        name="public-appointment-confirm",
    ),
    path(
        "public/appointments/<str:token>/cancel/",
        PublicRespondView.as_view(response_kind=ConfirmationResponse.CANCEL),
        name="public-appointment-cancel",
    ),
    path("public/quotes/<str:token>/", PublicQuoteView.as_view(), name="public-quote"),
    path(
        "public/quotes/<str:token>/approve/",
        PublicQuoteDecisionView.as_view(decision=QuoteDecision.APPROVE),
        name="public-quote-approve",
    ),
    path(
        "public/quotes/<str:token>/reject/",
        PublicQuoteDecisionView.as_view(decision=QuoteDecision.REJECT),
        name="public-quote-reject",
    ),
    path("me/", MeView.as_view(), name="me"),
    path("me/email-confirmation/", ResendEmailConfirmationView.as_view(), name="me-email-confirmation"),
    path("tenant/", CurrentTenantView.as_view(), name="current-tenant"),
    path("crm/", include("crm.urls")),
    path("scheduling/", include("scheduling.urls")),
    path("quotes/", include("quotes.urls")),
    path("work-orders/", include("work_orders.urls")),
    path("conversations/", include("conversations.urls")),
    *router.urls,
]


def health(request):
    return JsonResponse({"status": "ok"})


urlpatterns = [
    path("health/", health, name="health"),
    path("admin/", admin.site.urls),
    path("api/v1/", include(api_v1)),
    # Só entre serviços; em produção, bloquear no proxy/rede.
    path("internal/v1/", include("integrations.urls")),
]

if settings.DEBUG:
    # Login da API navegável (sessão só existe com DEBUG).
    urlpatterns.append(path("api-auth/", include("rest_framework.urls")))
