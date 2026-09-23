from django.urls import path
from rest_framework.routers import SimpleRouter

from scheduling.api import (
    AppointmentViewSet,
    AvailabilityView,
    ProfessionalViewSet,
    ServiceViewSet,
    TimeOffViewSet,
    WorkingHoursViewSet,
)

router = SimpleRouter()
router.register("services", ServiceViewSet, basename="service")
router.register("professionals", ProfessionalViewSet, basename="professional")
router.register("working-hours", WorkingHoursViewSet, basename="working-hours")
router.register("time-off", TimeOffViewSet, basename="time-off")
router.register("appointments", AppointmentViewSet, basename="appointment")

urlpatterns = [
    path("availability/", AvailabilityView.as_view(), name="availability"),
    *router.urls,
]
