import uuid
from datetime import datetime, timedelta, timezone
import jwt
import pytest
from app.core.config import get_settings
from tests.conftest import auth_headers


@pytest.mark.parametrize(
    ("email", "password", "expected_role"),
    [
        ("admin@shipmentportal.local", "Admin@123", "admin"),
        ("operator@shipmentportal.local", "Operator@123", "operator"),
        ("viewer@shipmentportal.local", "Viewer@123", "viewer"),
        ("ADMIN@SHIPMENTPORTAL.LOCAL", "Admin@123", "admin"),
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
    assert user["email"] == email.lower()
    assert user["is_active"] is True
    assert "password_hash" not in user
    assert "password" not in user
    assert set(user.keys()) == {"id", "email", "full_name", "role", "is_active", "created_at"}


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
    operator = seed_users["operator"]
    operator.is_active = False
    db_session.commit()

    res = client.post(
        "/api/v1/auth/login",
        json={"email": "operator@shipmentportal.local", "password": "Operator@123"},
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
    admin = seed_users["admin"]
    expired_payload = {
        "sub": str(admin.id),
        "role": admin.role,
        "exp": datetime.now(timezone.utc) - timedelta(minutes=5),
    }
    expired_token = jwt.encode(expired_payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)

    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {expired_token}"})
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "UNAUTHORIZED"


def test_auth_me_returns_current_user_with_valid_token(client, seed_users):
    headers = auth_headers(client, "operator@shipmentportal.local", "Operator@123")
    res = client.get("/api/v1/auth/me", headers=headers)
    assert res.status_code == 200
    body = res.json()
    assert body["email"] == "operator@shipmentportal.local"
    assert body["role"] == "operator"
    assert body["is_active"] is True
    assert "password_hash" not in body


@pytest.mark.parametrize(
    ("email", "password"),
    [
        ("operator@shipmentportal.local", "Operator@123"),
        ("viewer@shipmentportal.local", "Viewer@123"),
    ],
)
def test_user_management_endpoints_forbidden_for_non_admins(client, seed_users, email, password):
    headers = auth_headers(client, email, password)
    target_id = seed_users["viewer"].id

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
            "role": "viewer",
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


def test_admin_can_list_create_and_validate_users(client, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")

    list_res = client.get("/api/v1/users", headers=admin_headers)
    assert list_res.status_code == 200
    users = list_res.json()
    assert len(users) == 3
    assert all("password_hash" not in u for u in users)

    create_res = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "email": "New.Operator@ShipmentPortal.Local",
            "full_name": "New Operator",
            "password": "NewUser@123",
            "role": "operator",
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["email"] == "new.operator@shipmentportal.local"
    assert created["full_name"] == "New Operator"
    assert created["role"] == "operator"
    assert created["is_active"] is True
    assert "password_hash" not in created

    dup_res = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "email": "NEW.OPERATOR@shipmentportal.local",
            "full_name": "Duplicate Operator",
            "password": "NewUser@123",
            "role": "viewer",
        },
    )
    assert dup_res.status_code == 409
    assert dup_res.json()["error"]["code"] == "DUPLICATE_EMAIL"

    invalid_role_res = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "email": "badrole@shipmentportal.local",
            "full_name": "Bad Role",
            "password": "NewUser@123",
            "role": "superadmin",
        },
    )
    assert invalid_role_res.status_code == 422
    assert invalid_role_res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_admin_updates_and_deactivates_user_revoking_token_and_login(client, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")

    create_res = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "email": "temp.user@shipmentportal.local",
            "full_name": "Temp User",
            "password": "TempUser@123",
            "role": "viewer",
        },
    )
    assert create_res.status_code == 201
    user_id = create_res.json()["id"]

    user_headers = auth_headers(client, "temp.user@shipmentportal.local", "TempUser@123")
    assert client.get("/api/v1/auth/me", headers=user_headers).status_code == 200

    patch_res = client.patch(
        f"/api/v1/users/{user_id}",
        headers=admin_headers,
        json={"role": "operator", "is_active": False, "full_name": "Updated Temp"},
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["role"] == "operator"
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
