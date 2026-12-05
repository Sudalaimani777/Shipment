import uuid
from datetime import datetime, timedelta, timezone
import jwt
import pytest
from app.auth.models import Role, User
from app.auth.repository import UserRepository
from app.auth.schemas import UserCreate, UserUpdate
from app.auth.service import AuthService
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import hash_password
from tests.conftest import auth_headers

EXPECTED_ROLE_PERMISSIONS = {
    "ADMIN": ["*"],
    "MANAGER": [
        "shipments:read",
        "shipments:write",
        "shipments:delete",
        "documents:write",
        "users:read",
        "roles:read",
    ],
    "DISPATCHER": ["shipments:read", "shipments:write", "documents:write"],
    "DRIVER": ["shipments:read", "shipments:status"],
    "VIEWER": ["shipments:read"],
}


@pytest.mark.parametrize(
    ("email", "password", "expected_role"),
    [
        ("admin@shipmentportal.local", "Admin@123", "ADMIN"),
        ("manager@shipmentportal.local", "Manager@123", "MANAGER"),
        ("dispatcher@shipmentportal.local", "Dispatcher@123", "DISPATCHER"),
        ("driver@shipmentportal.local", "Driver@123", "DRIVER"),
        ("viewer@shipmentportal.local", "Viewer@123", "VIEWER"),
        ("ADMIN@SHIPMENTPORTAL.LOCAL", "Admin@123", "ADMIN"),
    ],
)
def test_login_succeeds_for_seeded_roles(client, seed_users, email, password, expected_role):
    res = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    body = res.json()
    assert body["token_type"] == "bearer"
    assert isinstance(body["access_token"], str) and body["access_token"]
    user = body["user"]
    assert user["role"] == expected_role
    assert user["permissions"] == EXPECTED_ROLE_PERMISSIONS[expected_role]
    assert user["email"] == email.lower()
    assert user["is_active"] is True
    assert "password_hash" not in user
    assert "password" not in user
    assert set(user.keys()) == {
        "id",
        "email",
        "full_name",
        "role",
        "permissions",
        "is_active",
        "created_at",
    }


def test_login_wrong_password_returns_401_error_envelope(client, seed_users):
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@shipmentportal.local", "password": "WrongPassword!"},
    )
    assert res.status_code == 401
    body = res.json()
    assert body["error"]["code"] == "INVALID_CREDENTIALS"
    assert isinstance(body["error"]["message"], str) and body["error"]["message"]
    assert "details" in body["error"]


def test_login_unknown_email_returns_401_error_envelope(client, seed_users):
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@shipmentportal.local", "password": "Admin@123"},
    )
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "INVALID_CREDENTIALS"


def test_login_inactive_user_returns_401_error_envelope(client, db_session, seed_users):
    dispatcher = seed_users["DISPATCHER"]
    dispatcher.is_active = False
    db_session.commit()

    res = client.post(
        "/api/v1/auth/login",
        json={"email": "dispatcher@shipmentportal.local", "password": "Dispatcher@123"},
    )
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "INVALID_CREDENTIALS"


def test_auth_me_requires_bearer_token(client, seed_users):
    res = client.get("/api/v1/auth/me")
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "UNAUTHORIZED"

    bad_res = client.get("/api/v1/auth/me", headers={"Authorization": "Bearer not-a-valid-jwt"})
    assert bad_res.status_code == 401
    assert bad_res.json()["error"]["code"] == "UNAUTHORIZED"


def test_auth_me_rejects_expired_token(client, seed_users):
    settings = get_settings()
    admin = seed_users["ADMIN"]
    expired_payload = {
        "sub": str(admin.id),
        "role": admin.role,
        "exp": datetime.now(timezone.utc) - timedelta(minutes=5),
    }
    expired_token = jwt.encode(expired_payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)

    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {expired_token}"})
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "UNAUTHORIZED"


@pytest.mark.parametrize(
    ("email", "password", "expected_role"),
    [
        ("admin@shipmentportal.local", "Admin@123", "ADMIN"),
        ("manager@shipmentportal.local", "Manager@123", "MANAGER"),
        ("dispatcher@shipmentportal.local", "Dispatcher@123", "DISPATCHER"),
        ("driver@shipmentportal.local", "Driver@123", "DRIVER"),
        ("viewer@shipmentportal.local", "Viewer@123", "VIEWER"),
    ],
)
def test_auth_me_returns_current_user_and_permissions_with_valid_token(
    client, seed_users, email, password, expected_role
):
    headers = auth_headers(client, email, password)
    res = client.get("/api/v1/auth/me", headers=headers)
    assert res.status_code == 200
    body = res.json()
    assert body["email"] == email
    assert body["role"] == expected_role
    assert body["permissions"] == EXPECTED_ROLE_PERMISSIONS[expected_role]
    assert body["is_active"] is True
    assert "password_hash" not in body


def test_roles_endpoint_requires_authentication(client, seed_users):
    res = client.get("/api/v1/roles")
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "UNAUTHORIZED"


@pytest.mark.parametrize(
    ("email", "password"),
    [
        ("admin@shipmentportal.local", "Admin@123"),
        ("manager@shipmentportal.local", "Manager@123"),
    ],
)
def test_roles_endpoint_returns_five_roles_for_admin_and_manager(client, seed_users, email, password):
    headers = auth_headers(client, email, password)
    res = client.get("/api/v1/roles", headers=headers)
    assert res.status_code == 200
    roles = res.json()
    assert len(roles) == 5
    by_code = {role["code"]: role for role in roles}
    assert set(by_code.keys()) == set(EXPECTED_ROLE_PERMISSIONS.keys())
    for code, expected_perms in EXPECTED_ROLE_PERMISSIONS.items():
        role_row = by_code[code]
        assert set(role_row.keys()) == {"id", "code", "name", "permissions", "created_at"}
        assert role_row["permissions"] == expected_perms
        assert isinstance(role_row["name"], str) and role_row["name"]


@pytest.mark.parametrize(
    ("email", "password"),
    [
        ("dispatcher@shipmentportal.local", "Dispatcher@123"),
        ("driver@shipmentportal.local", "Driver@123"),
        ("viewer@shipmentportal.local", "Viewer@123"),
    ],
)
def test_roles_endpoint_forbidden_for_dispatcher_driver_viewer(client, seed_users, email, password):
    headers = auth_headers(client, email, password)
    res = client.get("/api/v1/roles", headers=headers)
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "FORBIDDEN"


@pytest.mark.parametrize(
    ("email", "password"),
    [
        ("dispatcher@shipmentportal.local", "Dispatcher@123"),
        ("driver@shipmentportal.local", "Driver@123"),
        ("viewer@shipmentportal.local", "Viewer@123"),
    ],
)
def test_user_management_endpoints_forbidden_for_non_managers_and_non_admins(
    client, seed_users, email, password
):
    headers = auth_headers(client, email, password)
    target_id = seed_users["VIEWER"].id

    list_res = client.get("/api/v1/users", headers=headers)
    assert list_res.status_code == 403
    assert list_res.json()["error"]["code"] == "FORBIDDEN"

    create_res = client.post(
        "/api/v1/users",
        headers=headers,
        json={
            "email": "blocked@shipmentportal.local",
            "full_name": "Blocked User",
            "password": "Password@123",
            "role": "VIEWER",
        },
    )
    assert create_res.status_code == 403
    assert create_res.json()["error"]["code"] == "FORBIDDEN"

    patch_res = client.patch(
        f"/api/v1/users/{target_id}",
        headers=headers,
        json={"full_name": "Should Fail"},
    )
    assert patch_res.status_code == 403
    assert patch_res.json()["error"]["code"] == "FORBIDDEN"


def test_manager_can_list_users_but_cannot_create_or_update_users(client, seed_users):
    manager_headers = auth_headers(client, "manager@shipmentportal.local", "Manager@123")
    target_id = seed_users["VIEWER"].id

    list_res = client.get("/api/v1/users", headers=manager_headers)
    assert list_res.status_code == 200
    users = list_res.json()
    assert len(users) == 5
    assert {u["role"] for u in users} == set(EXPECTED_ROLE_PERMISSIONS.keys())
    for user in users:
        assert "password_hash" not in user
        assert user["permissions"] == EXPECTED_ROLE_PERMISSIONS[user["role"]]

    create_res = client.post(
        "/api/v1/users",
        headers=manager_headers,
        json={
            "email": "blocked.by.manager@shipmentportal.local",
            "full_name": "Blocked User",
            "password": "Password@123",
            "role": "VIEWER",
        },
    )
    assert create_res.status_code == 403
    assert create_res.json()["error"]["code"] == "FORBIDDEN"

    patch_res = client.patch(
        f"/api/v1/users/{target_id}",
        headers=manager_headers,
        json={"full_name": "Should Fail"},
    )
    assert patch_res.status_code == 403
    assert patch_res.json()["error"]["code"] == "FORBIDDEN"


def test_admin_can_list_create_and_validate_users(client, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")

    list_res = client.get("/api/v1/users", headers=admin_headers)
    assert list_res.status_code == 200
    users = list_res.json()
    assert len(users) == 5
    assert all("password_hash" not in u for u in users)
    assert all(u["permissions"] == EXPECTED_ROLE_PERMISSIONS[u["role"]] for u in users)

    create_res = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "email": "New.Dispatcher@ShipmentPortal.Local",
            "full_name": "New Dispatcher",
            "password": "NewUser@123",
            "role": "DISPATCHER",
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["email"] == "new.dispatcher@shipmentportal.local"
    assert created["full_name"] == "New Dispatcher"
    assert created["role"] == "DISPATCHER"
    assert created["permissions"] == EXPECTED_ROLE_PERMISSIONS["DISPATCHER"]
    assert created["is_active"] is True
    assert "password_hash" not in created

    dup_res = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "email": "NEW.DISPATCHER@shipmentportal.local",
            "full_name": "Duplicate Dispatcher",
            "password": "NewUser@123",
            "role": "VIEWER",
        },
    )
    assert dup_res.status_code == 409
    assert dup_res.json()["error"]["code"] == "DUPLICATE_EMAIL"

    for invalid_role in ("OPERATOR", "SUPERADMIN", "admin", "operator"):
        invalid_role_res = client.post(
            "/api/v1/users",
            headers=admin_headers,
            json={
                "email": f"badrole.{invalid_role.lower()}@shipmentportal.local",
                "full_name": "Bad Role",
                "password": "NewUser@123",
                "role": invalid_role,
            },
        )
        assert invalid_role_res.status_code == 422
        assert invalid_role_res.json()["error"]["code"] == "VALIDATION_ERROR"

        invalid_patch_res = client.patch(
            f"/api/v1/users/{created['id']}",
            headers=admin_headers,
            json={"role": invalid_role},
        )
        assert invalid_patch_res.status_code == 422
        assert invalid_patch_res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_admin_updates_and_deactivates_user_revoking_token_and_login(client, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")

    create_res = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "email": "temp.user@shipmentportal.local",
            "full_name": "Temp User",
            "password": "TempUser@123",
            "role": "VIEWER",
        },
    )
    assert create_res.status_code == 201
    assert create_res.json()["permissions"] == EXPECTED_ROLE_PERMISSIONS["VIEWER"]
    user_id = create_res.json()["id"]

    user_headers = auth_headers(client, "temp.user@shipmentportal.local", "TempUser@123")
    assert client.get("/api/v1/auth/me", headers=user_headers).status_code == 200

    patch_res = client.patch(
        f"/api/v1/users/{user_id}",
        headers=admin_headers,
        json={"role": "DISPATCHER", "is_active": False, "full_name": "Updated Temp"},
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["role"] == "DISPATCHER"
    assert updated["permissions"] == EXPECTED_ROLE_PERMISSIONS["DISPATCHER"]
    assert updated["is_active"] is False
    assert updated["full_name"] == "Updated Temp"

    me_after_deactivate = client.get("/api/v1/auth/me", headers=user_headers)
    assert me_after_deactivate.status_code == 401
    assert me_after_deactivate.json()["error"]["code"] == "UNAUTHORIZED"

    login_after_deactivate = client.post(
        "/api/v1/auth/login",
        json={"email": "temp.user@shipmentportal.local", "password": "TempUser@123"},
    )
    assert login_after_deactivate.status_code == 401
    assert login_after_deactivate.json()["error"]["code"] == "INVALID_CREDENTIALS"


def test_admin_patch_nonexistent_user_returns_404(client, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    res = client.patch(
        f"/api/v1/users/{uuid.uuid4()}",
        headers=admin_headers,
        json={"is_active": False},
    )
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "NOT_FOUND"


def test_auth_service_rejects_unseeded_role_in_database(db_session, seed_users):
    from app.auth.repository import RoleRepository

    # Remove DRIVER role row after ensuring no users reference it, then verify service rejects unknown role with 422
    driver_user = db_session.query(User).filter_by(role="DRIVER").one()
    driver_user.role = "VIEWER"
    db_session.commit()
    driver_role = db_session.query(Role).filter_by(code="DRIVER").one()
    db_session.delete(driver_role)
    db_session.commit()

    service = AuthService(UserRepository(db_session), RoleRepository(db_session))
    with pytest.raises(AppError) as create_exc:
        service.create_user(
            UserCreate(
                email="missing.role@shipmentportal.local",
                full_name="Missing Role",
                password="Password@123",
                role="DRIVER",
            )
        )
    assert create_exc.value.status_code == 422
    assert create_exc.value.code == "VALIDATION_ERROR"

    with pytest.raises(AppError) as update_exc:
        service.update_user(driver_user.id, UserUpdate(role="DRIVER"))
    assert update_exc.value.status_code == 422
    assert update_exc.value.code == "VALIDATION_ERROR"


def test_role_without_shipments_read_is_forbidden_from_shipment_gets(client, db_session, seed_users):
    no_read_role = Role(code="AUDITOR_NO_READ", name="No Read", permissions=["roles:read"])
    db_session.add(no_read_role)
    db_session.flush()
    limited_user = User(
        email="limited@shipmentportal.local",
        full_name="Limited User",
        password_hash=hash_password("Limited@123"),
        role="AUDITOR_NO_READ",
        is_active=True,
    )
    db_session.add(limited_user)
    db_session.commit()

    settings = get_settings()
    token = jwt.encode(
        {
            "sub": str(limited_user.id),
            "role": limited_user.role,
            "exp": datetime.now(timezone.utc) + timedelta(minutes=15),
        },
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )
    headers = {"Authorization": f"Bearer {token}"}

    me_res = client.get("/api/v1/auth/me", headers=headers)
    assert me_res.status_code == 200
    assert me_res.json()["role"] == "AUDITOR_NO_READ"
    assert me_res.json()["permissions"] == ["roles:read"]

    fake_id = uuid.uuid4()
    for path in (
        "/api/v1/shipments",
        "/api/v1/shipments/export",
        f"/api/v1/shipments/{fake_id}",
        f"/api/v1/shipments/{fake_id}/label.pdf",
    ):
        res = client.get(path, headers=headers)
        assert res.status_code == 403
        assert res.json()["error"]["code"] == "FORBIDDEN"
