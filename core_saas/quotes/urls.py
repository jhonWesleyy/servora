from rest_framework.routers import SimpleRouter

from quotes.api import QuoteViewSet

router = SimpleRouter()
router.register("", QuoteViewSet, basename="quote")

urlpatterns = router.urls
