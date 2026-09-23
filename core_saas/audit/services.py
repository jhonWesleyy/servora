from audit.models import AuditLog


def record(action, *, tenant=None, actor=None, target=None, changes=None, request=None):
    """Write an audit entry. `action` is a dotted code, e.g. `membership.role_changed`."""
    if request is not None:
        actor = actor or (request.user if request.user.is_authenticated else None)
        tenant = tenant or getattr(request, "tenant", None)
    return AuditLog.objects.create(
        tenant=tenant,
        actor=actor,
        action=action,
        target_type=target._meta.label_lower if target is not None else "",
        target_id=str(target.pk) if target is not None else "",
        changes=changes or {},
        ip_address=request.META.get("REMOTE_ADDR") if request is not None else None,
    )
