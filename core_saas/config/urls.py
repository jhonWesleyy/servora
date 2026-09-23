from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from identity.api import MemberViewSet, MeView
from tenants.api import CurrentTenantView

router = DefaultRouter()
router.register("members", MemberViewSet, basename="member")

api_v1 = [
    path("me/", MeView.as_view(), name="me"),
    path("tenant/", CurrentTenantView.as_view(), name="current-tenant"),
    path("crm/", include("crm.urls")),
    path("scheduling/", include("scheduling.urls")),
    *router.urls,
]


def health(request):
    return JsonResponse({"status": "ok"})


urlpatterns = [
    path("health/", health, name="health"),
    path("admin/", admin.site.urls),
    path("api/v1/", include(api_v1)),
    path("api-auth/", include("rest_framework.urls")),
]
