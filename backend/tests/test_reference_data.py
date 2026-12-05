import uuid
from decimal import Decimal
import pytest
from app.warehouses.models import ParcelPreset, Warehouse
from tests.conftest import auth_headers


def _warehouse_payload(**overrides):
    data = {
        "code": "wh-east",
        "name": "East Coast Hub",
        "contact_name": "Alex Mercer",
        "phone": "+1-555-0199",
        "address_line1": "200 Harbor Blvd",
        "address_line2": "Dock 4",
        "city": "Newark",
        "state": "NJ",
        "postal_code": "07102",
        "country": "us",
        "is_default": False,
        "is_active": True,
    }
    data.update(overrides)
    return data


def _recipient_payload(**overrides):
    data = {
        "label": "Acme HQ",
        "contact_name": "Jane Doe",
        "phone": "+1-555-0123",
        "email": "jane@acme.example",
        "address_line1": "500 Market St",
        "address_line2": "Floor 3",
        "city": "San Francisco",
        "state": "CA",
        "postal_code": "94105",
        "country": "us",
    }
    data.update(overrides)
    return data


def _preset_payload(**overrides):
    data = {
        "name": "Extra Small Mailer",
        "length_cm": "15.00",
        "width_cm": "10.00",
        "height_cm": "5.00",
        "default_weight_kg": "0.50",
        "is_active": True,
    }
    data.update(overrides)
    return data


def test_reference_endpoints_require_authentication(client, seed_users):
    for path in (
        "/api/v1/warehouses",
        "/api/v1/parcel-presets",
        "/api/v1/recipient-addresses",
        "/api/v1/carriers",
    ):
        res = client.get(path)
        assert res.status_code == 401
        assert res.json()["error"]["code"] == "UNAUTHORIZED"


def test_viewer_can_read_reference_data_and_is_forbidden_from_mutations(client, db_session, seed_users):
    viewer_headers = auth_headers(client, "viewer@shipmentportal.local", "Viewer@123")
    wh = db_session.query(Warehouse).filter_by(code="WH-MAIN").one()

    for path in (
        "/api/v1/warehouses",
        "/api/v1/parcel-presets",
        "/api/v1/recipient-addresses",
        "/api/v1/carriers",
    ):
        res = client.get(path, headers=viewer_headers)
        assert res.status_code == 200
        assert isinstance(res.json(), list)

    assert client.post(
        "/api/v1/recipient-addresses",
        headers=viewer_headers,
        json=_recipient_payload(),
    ).status_code == 403

    assert client.post(
        "/api/v1/warehouses",
        headers=viewer_headers,
        json=_warehouse_payload(),
    ).status_code == 403

    assert client.patch(
        f"/api/v1/warehouses/{wh.id}",
        headers=viewer_headers,
        json={"name": "Blocked"},
    ).status_code == 403

    assert client.post(
        "/api/v1/parcel-presets",
        headers=viewer_headers,
        json=_preset_payload(),
    ).status_code == 403

    preset = db_session.query(ParcelPreset).first()
    assert client.patch(
        f"/api/v1/parcel-presets/{preset.id}",
        headers=viewer_headers,
        json={"is_active": False},
    ).status_code == 403

    assert client.patch(
        "/api/v1/carriers/fedex",
        headers=viewer_headers,
        json={"is_enabled": False},
    ).status_code == 403


def test_driver_can_read_reference_data_and_is_forbidden_from_all_mutations(client, db_session, seed_users):
    driver_headers = auth_headers(client, "driver@shipmentportal.local", "Driver@123")
    wh = db_session.query(Warehouse).filter_by(code="WH-MAIN").one()
    preset = db_session.query(ParcelPreset).first()

    for path in (
        "/api/v1/warehouses",
        "/api/v1/parcel-presets",
        "/api/v1/recipient-addresses",
        "/api/v1/carriers",
    ):
        res = client.get(path, headers=driver_headers)
        assert res.status_code == 200
        assert isinstance(res.json(), list)

    for method, path, body in (
        ("POST", "/api/v1/recipient-addresses", _recipient_payload()),
        ("POST", "/api/v1/warehouses", _warehouse_payload()),
        ("PATCH", f"/api/v1/warehouses/{wh.id}", {"name": "Blocked"}),
        ("POST", "/api/v1/parcel-presets", _preset_payload()),
        ("PATCH", f"/api/v1/parcel-presets/{preset.id}", {"is_active": False}),
        ("PATCH", "/api/v1/carriers/fedex", {"is_enabled": False}),
    ):
        res = client.request(method, path, headers=driver_headers, json=body)
        assert res.status_code == 403
        assert res.json()["error"]["code"] == "FORBIDDEN"


def test_manager_can_create_recipient_but_is_forbidden_from_admin_settings_mutations(
    client, db_session, seed_users
):
    manager_headers = auth_headers(client, "manager@shipmentportal.local", "Manager@123")
    wh = db_session.query(Warehouse).filter_by(code="WH-MAIN").one()
    preset = db_session.query(ParcelPreset).first()

    create_res = client.post(
        "/api/v1/recipient-addresses",
        headers=manager_headers,
        json=_recipient_payload(label="Manager Recipient"),
    )
    assert create_res.status_code == 201
    assert create_res.json()["label"] == "Manager Recipient"

    for method, path, body in (
        ("POST", "/api/v1/warehouses", _warehouse_payload()),
        ("PATCH", f"/api/v1/warehouses/{wh.id}", {"name": "Blocked"}),
        ("POST", "/api/v1/parcel-presets", _preset_payload()),
        ("PATCH", f"/api/v1/parcel-presets/{preset.id}", {"is_active": False}),
        ("PATCH", "/api/v1/carriers/fedex", {"is_enabled": False}),
    ):
        res = client.request(method, path, headers=manager_headers, json=body)
        assert res.status_code == 403
        assert res.json()["error"]["code"] == "FORBIDDEN"


def test_dispatcher_can_create_and_search_recipients_but_cannot_mutate_admin_resources(
    client, db_session, seed_users
):
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    wh = db_session.query(Warehouse).filter_by(code="WH-MAIN").one()

    create_one = client.post(
        "/api/v1/recipient-addresses",
        headers=dispatcher_headers,
        json=_recipient_payload(
            label="West Warehouse",
            contact_name="Maria Garcia",
            city="Seattle",
            postal_code="98101",
            country="us",
        ),
    )
    assert create_one.status_code == 201
    created = create_one.json()
    assert created["country"] == "US"
    assert created["label"] == "West Warehouse"

    create_two = client.post(
        "/api/v1/recipient-addresses",
        headers=dispatcher_headers,
        json=_recipient_payload(
            label="Midtown Office",
            contact_name="Liam Chen",
            city="Chicago",
            postal_code="60601",
            country="ca",
        ),
    )
    assert create_two.status_code == 201
    assert create_two.json()["country"] == "CA"

    # Case-insensitive search across label, contact_name, city, postal_code
    by_label = client.get("/api/v1/recipient-addresses?q=midtown", headers=dispatcher_headers)
    assert by_label.status_code == 200
    assert [r["contact_name"] for r in by_label.json()] == ["Liam Chen"]

    by_contact = client.get("/api/v1/recipient-addresses?q=MARIA", headers=dispatcher_headers)
    assert by_contact.status_code == 200
    assert [r["city"] for r in by_contact.json()] == ["Seattle"]

    by_city = client.get("/api/v1/recipient-addresses?q=chica", headers=dispatcher_headers)
    assert by_city.status_code == 200
    assert len(by_city.json()) == 1

    by_postal = client.get("/api/v1/recipient-addresses?q=98101", headers=dispatcher_headers)
    assert by_postal.status_code == 200
    assert [r["label"] for r in by_postal.json()] == ["West Warehouse"]

    # Dispatcher forbidden on admin-only resources
    assert client.post(
        "/api/v1/warehouses",
        headers=dispatcher_headers,
        json=_warehouse_payload(),
    ).status_code == 403

    assert client.patch(
        f"/api/v1/warehouses/{wh.id}",
        headers=dispatcher_headers,
        json={"name": "Blocked"},
    ).status_code == 403

    assert client.post(
        "/api/v1/parcel-presets",
        headers=dispatcher_headers,
        json=_preset_payload(),
    ).status_code == 403

    assert client.patch(
        "/api/v1/carriers/fedex",
        headers=dispatcher_headers,
        json={"is_enabled": False},
    ).status_code == 403


def test_admin_creates_warehouse_switches_default_and_rejects_duplicate_code(client, db_session, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")

    create_res = client.post(
        "/api/v1/warehouses",
        headers=admin_headers,
        json=_warehouse_payload(code="  wh-west  ", is_default=True, is_active=True),
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["code"] == "WH-WEST"
    assert created["country"] == "US"
    assert created["is_default"] is True

    # Only 1 warehouse should remain default
    all_warehouses = client.get("/api/v1/warehouses", headers=admin_headers).json()
    defaults = [w for w in all_warehouses if w["is_default"]]
    assert len(defaults) == 1
    assert defaults[0]["code"] == "WH-WEST"

    # Duplicate code (different casing/whitespace) -> 409 DUPLICATE_WAREHOUSE_CODE
    dup_res = client.post(
        "/api/v1/warehouses",
        headers=admin_headers,
        json=_warehouse_payload(code="wh-west"),
    )
    assert dup_res.status_code == 409
    assert dup_res.json()["error"]["code"] == "DUPLICATE_WAREHOUSE_CODE"


def test_admin_patches_warehouse_and_filters_active_only(client, db_session, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    wh_main = db_session.query(Warehouse).filter_by(code="WH-MAIN").one()

    create_res = client.post(
        "/api/v1/warehouses",
        headers=admin_headers,
        json=_warehouse_payload(code="WH-SEC", is_default=False, is_active=False),
    )
    assert create_res.status_code == 201
    sec_id = create_res.json()["id"]

    active_list = client.get("/api/v1/warehouses?active_only=true", headers=admin_headers).json()
    assert [w["code"] for w in active_list] == ["WH-MAIN"]

    # Promote WH-SEC to default and active
    patch_res = client.patch(
        f"/api/v1/warehouses/{sec_id}",
        headers=admin_headers,
        json={"is_default": True, "is_active": True, "name": "Secondary Hub"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["is_default"] is True
    assert patch_res.json()["name"] == "Secondary Hub"

    all_wh = client.get("/api/v1/warehouses", headers=admin_headers).json()
    defaults = [w["code"] for w in all_wh if w["is_default"]]
    assert defaults == ["WH-SEC"]

    # Changing code to existing WH-MAIN -> 409 DUPLICATE_WAREHOUSE_CODE
    conflict_res = client.patch(
        f"/api/v1/warehouses/{sec_id}",
        headers=admin_headers,
        json={"code": "wh-main"},
    )
    assert conflict_res.status_code == 409
    assert conflict_res.json()["error"]["code"] == "DUPLICATE_WAREHOUSE_CODE"

    # Missing warehouse -> 404 NOT_FOUND
    missing_res = client.patch(
        f"/api/v1/warehouses/{uuid.uuid4()}",
        headers=admin_headers,
        json={"name": "Nope"},
    )
    assert missing_res.status_code == 404
    assert missing_res.json()["error"]["code"] == "NOT_FOUND"
    assert wh_main.id is not None


@pytest.mark.parametrize(
    "bad_fields",
    [
        {"length_cm": "0"},
        {"width_cm": "-2.5"},
        {"height_cm": "0.00"},
        {"default_weight_kg": "-1"},
    ],
)
def test_admin_parcel_preset_validates_positive_dimensions(client, seed_users, bad_fields):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    res = client.post(
        "/api/v1/parcel-presets",
        headers=admin_headers,
        json=_preset_payload(**bad_fields),
    )
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_admin_creates_patches_and_deduplicates_parcel_presets(client, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")

    create_res = client.post(
        "/api/v1/parcel-presets",
        headers=admin_headers,
        json=_preset_payload(name="Custom Crate", is_active=False),
    )
    assert create_res.status_code == 201
    preset = create_res.json()
    assert preset["name"] == "Custom Crate"
    assert Decimal(str(preset["length_cm"])) == Decimal("15.00")

    dup_res = client.post(
        "/api/v1/parcel-presets",
        headers=admin_headers,
        json=_preset_payload(name="custom crate"),
    )
    assert dup_res.status_code == 409
    assert dup_res.json()["error"]["code"] == "DUPLICATE_PRESET_NAME"

    active_only = client.get("/api/v1/parcel-presets?active_only=true", headers=admin_headers).json()
    assert all(p["name"] != "Custom Crate" for p in active_only)

    patch_res = client.patch(
        f"/api/v1/parcel-presets/{preset['id']}",
        headers=admin_headers,
        json={"is_active": True, "default_weight_kg": "2.25"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["is_active"] is True
    assert Decimal(str(patch_res.json()["default_weight_kg"])) == Decimal("2.25")

    dup_patch_res = client.patch(
        f"/api/v1/parcel-presets/{preset['id']}",
        headers=admin_headers,
        json={"name": "small box"},
    )
    assert dup_patch_res.status_code == 409
    assert dup_patch_res.json()["error"]["code"] == "DUPLICATE_PRESET_NAME"

    missing_res = client.patch(
        f"/api/v1/parcel-presets/{uuid.uuid4()}",
        headers=admin_headers,
        json={"is_active": False},
    )
    assert missing_res.status_code == 404
    assert missing_res.json()["error"]["code"] == "NOT_FOUND"


def test_admin_updates_carrier_and_rejects_invalid_multiplier_or_unknown_code(client, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")

    patch_res = client.patch(
        "/api/v1/carriers/ups",
        headers=admin_headers,
        json={"is_enabled": False, "rate_multiplier": "1.25"},
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["code"] == "ups"
    assert updated["is_enabled"] is False
    assert Decimal(str(updated["rate_multiplier"])) == Decimal("1.25")

    for bad_multiplier in ("0", "-0.50", "10.01"):
        bad_res = client.patch(
            "/api/v1/carriers/fedex",
            headers=admin_headers,
            json={"rate_multiplier": bad_multiplier},
        )
        assert bad_res.status_code == 422
        assert bad_res.json()["error"]["code"] == "VALIDATION_ERROR"

    missing_res = client.patch(
        "/api/v1/carriers/unknown-carrier",
        headers=admin_headers,
        json={"is_enabled": False},
    )
    assert missing_res.status_code == 404
    assert missing_res.json()["error"]["code"] == "NOT_FOUND"
