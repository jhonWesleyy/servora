from django.contrib import admin

from scheduling.models import Appointment, Professional, Service, TimeOff, WorkingHours


@admin.register(Service)
class ServiceAdmin(admin.ModelAdmin):
    list_display = ["name", "tenant", "duration_minutes", "price", "is_active"]
    list_filter = ["is_active", "tenant"]
    search_fields = ["name"]


class WorkingHoursInline(admin.TabularInline):
    model = WorkingHours
    extra = 0


@admin.register(Professional)
class ProfessionalAdmin(admin.ModelAdmin):
    list_display = ["name", "tenant", "is_active"]
    list_filter = ["is_active", "tenant"]
    search_fields = ["name"]
    filter_horizontal = ["services"]
    inlines = [WorkingHoursInline]


@admin.register(TimeOff)
class TimeOffAdmin(admin.ModelAdmin):
    list_display = ["professional", "starts_at", "ends_at", "reason"]
    list_filter = ["tenant"]


@admin.register(Appointment)
class AppointmentAdmin(admin.ModelAdmin):
    list_display = ["starts_at", "customer", "professional", "service", "status", "tenant"]
    list_filter = ["status", "tenant"]
    search_fields = ["customer__full_name", "customer__phone", "professional__name"]
    date_hierarchy = "starts_at"
    raw_id_fields = ["customer", "professional", "service"]
