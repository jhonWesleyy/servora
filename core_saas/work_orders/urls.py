from rest_framework.routers import SimpleRouter

from work_orders.api import WorkOrderViewSet

router = SimpleRouter()
router.register("", WorkOrderViewSet, basename="work-order")

urlpatterns = router.urls
