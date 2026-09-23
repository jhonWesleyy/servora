from django.contrib import admin

from work_orders.models import WorkOrder, WorkOrderHistory, WorkOrderItem


class WorkOrderItemInline(admin.TabularInline):
    model = WorkOrderItem
    extra = 0
    raw_id_fields = ["service"]


class WorkOrderHistoryInline(admin.TabularInline):
    model = WorkOrderHistory
    extra = 0
    readonly_fields = ["from_status", "to_status", "note", "actor", "created_at"]
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(WorkOrder)
class WorkOrderAdmin(admin.ModelAdmin):
    list_display = ["number", "tenant", "customer", "status", "assigned_to", "total", "created_at"]
    list_filter = ["status", "tenant"]
    search_fields = ["customer__full_name", "customer__phone"]
    raw_id_fields = ["customer", "assigned_to"]
    readonly_fields = ["number", "quote", "subtotal", "total", "started_at", "completed_at", "cancelled_at"]
    inlines = [WorkOrderItemInline, WorkOrderHistoryInline]
