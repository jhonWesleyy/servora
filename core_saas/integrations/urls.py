from django.urls import path

from integrations.internal import ResolveCustomerView

urlpatterns = [
    path("customers/resolve/", ResolveCustomerView.as_view(), name="internal-resolve-customer"),
]
