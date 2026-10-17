from django.urls import path

from integrations.internal import DueConfirmationsView, ResolveCustomerView, RespondToConfirmationView

urlpatterns = [
    path("customers/resolve/", ResolveCustomerView.as_view(), name="internal-resolve-customer"),
    path("confirmations/due/", DueConfirmationsView.as_view(), name="internal-due-confirmations"),
    path("confirmations/respond/", RespondToConfirmationView.as_view(), name="internal-respond-confirmation"),
]
