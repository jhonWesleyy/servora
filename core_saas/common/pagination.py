from rest_framework.pagination import PageNumberPagination


class Pagination(PageNumberPagination):
    """Default page of 50; clients may ask for up to 500 (e.g. a whole day of agenda)."""

    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 500
