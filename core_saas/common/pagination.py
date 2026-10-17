from rest_framework.pagination import PageNumberPagination


class Pagination(PageNumberPagination):
    """Página padrão de 50; o cliente pode pedir até 500 (ex.: um dia inteiro de agenda)."""

    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 500
