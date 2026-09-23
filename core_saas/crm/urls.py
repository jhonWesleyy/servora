from rest_framework.routers import SimpleRouter

from crm.api import CustomerViewSet, TagViewSet

router = SimpleRouter()
router.register("customers", CustomerViewSet, basename="customer")
router.register("tags", TagViewSet, basename="tag")

urlpatterns = router.urls
