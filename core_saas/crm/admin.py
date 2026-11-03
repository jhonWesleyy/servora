from django.contrib import admin

from crm.models import Address, CommunicationConsent, Customer, Tag


class ConsentInline(admin.TabularInline):
    model = CommunicationConsent
    extra = 0
    readonly_fields = ["tenant", "channel", "granted", "source", "updated_at"]
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False


class AddressInline(admin.StackedInline):
    model = Address
    extra = 0
    # Uma tupla só, porque `fields` e `readonly_fields` têm tipos diferentes nos stubs do Django.
    readonly_fields = (
        "label",
        "postal_code",
        "street",
        "number",
        "complement",
        "neighborhood",
        "city",
        "state",
        "reference",
    )
    fields = readonly_fields
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(Customer)
class CustomerAdmin(admin.ModelAdmin):
    list_display = ["full_name", "tenant", "phone", "email", "status", "source", "created_at"]
    list_filter = ["status", "source", "tenant"]
    search_fields = ["full_name", "phone", "email"]
    autocomplete_fields = ["tenant"]
    filter_horizontal = ["tags"]
    inlines = [AddressInline, ConsentInline]


@admin.register(Tag)
class TagAdmin(admin.ModelAdmin):
    list_display = ["name", "tenant", "color"]
    list_filter = ["tenant"]
    search_fields = ["name"]
