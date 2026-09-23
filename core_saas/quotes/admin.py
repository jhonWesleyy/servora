from django.contrib import admin

from quotes.models import Quote, QuoteItem


class QuoteItemInline(admin.TabularInline):
    model = QuoteItem
    extra = 0
    raw_id_fields = ["service"]


@admin.register(Quote)
class QuoteAdmin(admin.ModelAdmin):
    list_display = ["number", "tenant", "customer", "status", "total", "valid_until", "created_at"]
    list_filter = ["status", "tenant"]
    search_fields = ["customer__full_name", "customer__phone"]
    raw_id_fields = ["customer"]
    readonly_fields = ["number", "subtotal", "total"]
    inlines = [QuoteItemInline]
