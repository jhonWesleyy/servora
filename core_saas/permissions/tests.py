from permissions.roles import Role, role_has_permission


def test_owner_has_every_permission():
    assert role_has_permission(Role.OWNER, "anything.at_all")


def test_admin_and_staff_permissions():
    assert role_has_permission(Role.ADMIN, "members.manage")
    assert role_has_permission(Role.STAFF, "tenant.view")
    assert not role_has_permission(Role.STAFF, "tenant.manage")


def test_unknown_role_has_no_permissions():
    assert not role_has_permission("ghost", "tenant.view")
