import csv
import io
import uuid
from datetime import datetime, timezone
from decimal import Decimal
import pytest
from app.core.errors import AppError
from app.shipments.models import Shipment, ShipmentEvent
from app.shipments.state_machine import ALL_STATUSES, get_allowed_next_statuses, validate_transition
from app.warehouses.models import RecipientAddress, Warehouse
from tests.conftest import auth_headers


def _recipient_payload(**overrides):
    data = {
        "label": "Springfield Office",
        "contact_name": "Jane Doe",
        "phone": "+1-555-0199",
        "email": "jane@example.com",
        "address_line1": "742 Evergreen Terrace",
        "address_line2": "Apt 2B",
        "city": "Springfield",
        "state": "IL",
        "postal_code": "62704",
        "country": "us",
    }
    data.update(overrides)
    return data


def _shipment_payload(warehouse_id, **overrides):
    data = {
        "origin_warehouse_id": str(warehouse_id),
        "order_reference": "ORD-1001",
        "recipient": _recipient_payload(),
        "weight_kg": "2.50",
        "length_cm": "30.00",
        "width_cm": "20.00",
        "height_cm": "15.00",
        "save_recipient": False,
        "book_now": False,
    }
    data.update(overrides)
    return data


def _get_default_warehouse(db_session) -> Warehouse:
    return db_session.query(Warehouse).filter_by(code="WH-MAIN").one()


def test_state_machine_all_statuses_and_transitions():
    assert ALL_STATUSES == (
        "draft",
        "label_created",
        "picked_up",
        "in_transit",
        "out_for_delivery",
        "exception",
        "delivered",
        "cancelled",
    )

    legal = [
        ("draft", "label_created"),
        ("draft", "cancelled"),
        ("label_created", "picked_up"),
        ("label_created", "cancelled"),
        ("picked_up", "in_transit"),
        ("in_transit", "out_for_delivery"),
        ("in_transit", "exception"),
        ("out_for_delivery", "delivered"),
        ("out_for_delivery", "exception"),
        ("exception", "in_transit"),
        ("exception", "delivered"),
    ]
    for src, dst in legal:
        validate_transition(src, dst)

    illegal = [
        ("draft", "picked_up"),
        ("draft", "delivered"),
        ("label_created", "in_transit"),
        ("picked_up", "cancelled"),
        ("in_transit", "cancelled"),
        ("out_for_delivery", "cancelled"),
        ("exception", "cancelled"),
        ("delivered", "in_transit"),
        ("delivered", "cancelled"),
        ("cancelled", "draft"),
        ("cancelled", "label_created"),
    ]
    for src, dst in illegal:
        with pytest.raises(AppError) as exc_info:
            validate_transition(src, dst)
        assert exc_info.value.status_code == 409
        assert exc_info.value.code == "INVALID_STATE_TRANSITION"


def test_shipment_endpoints_require_authentication(client, seed_users):
    fake_id = uuid.uuid4()
    requests = [
        ("GET", "/api/v1/shipments"),
        ("GET", "/api/v1/shipments/stats"),
        ("GET", "/api/v1/shipments/new-numbers"),
        ("GET", "/api/v1/shipments/track/FDX-NOTREAL"),
        ("GET", "/api/v1/shipments/export"),
        ("POST", "/api/v1/shipments/rates"),
        ("POST", "/api/v1/shipments"),
        ("GET", f"/api/v1/shipments/{fake_id}"),
        ("PATCH", f"/api/v1/shipments/{fake_id}"),
        ("PATCH", f"/api/v1/shipments/{fake_id}/status"),
        ("DELETE", f"/api/v1/shipments/{fake_id}"),
        ("POST", f"/api/v1/shipments/{fake_id}/book"),
        ("POST", f"/api/v1/shipments/{fake_id}/void"),
        ("POST", f"/api/v1/shipments/{fake_id}/clone"),
        ("POST", f"/api/v1/shipments/{fake_id}/advance-tracking"),
        ("GET", f"/api/v1/shipments/{fake_id}/label.pdf"),
    ]
    for method, path in requests:
        res = client.request(method, path)
        assert res.status_code == 401
        assert res.json()["error"]["code"] == "UNAUTHORIZED"


def test_rbac_viewer_can_read_and_export_but_forbidden_on_mutations(client, db_session, seed_users):
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    viewer_headers = auth_headers(client, "viewer@shipmentportal.local", "Viewer@123")
    wh = _get_default_warehouse(db_session)

    booked_res = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh.id,
            book_now=True,
            carrier_code="fedex",
            service_level="FedEx Ground",
        ),
    )
    assert booked_res.status_code == 201
    shipment_id = booked_res.json()["id"]

    # Viewer allowed on reads, export, and label PDF
    assert client.get("/api/v1/shipments", headers=viewer_headers).status_code == 200
    assert client.get("/api/v1/shipments/export", headers=viewer_headers).status_code == 200
    assert client.get(f"/api/v1/shipments/{shipment_id}", headers=viewer_headers).status_code == 200
    label_res = client.get(f"/api/v1/shipments/{shipment_id}/label.pdf", headers=viewer_headers)
    assert label_res.status_code == 200
    assert label_res.headers["content-type"].startswith("application/pdf")

    # Viewer forbidden on all mutation / quote endpoints
    forbidden_calls = [
        (
            "POST",
            "/api/v1/shipments/rates",
            {
                "origin_warehouse_id": str(wh.id),
                "recipient": {"postal_code": "62704", "country": "US", "city": "Springfield", "state": "IL"},
                "parcel": {"weight_kg": "2.00", "length_cm": "20.00", "width_cm": "15.00", "height_cm": "10.00"},
            },
        ),
        ("POST", "/api/v1/shipments", _shipment_payload(wh.id)),
        ("PATCH", f"/api/v1/shipments/{shipment_id}", {"order_reference": "BLOCKED"}),
        ("POST", f"/api/v1/shipments/{shipment_id}/book", {"carrier_code": "fedex", "service_level": "FedEx Ground"}),
        ("POST", f"/api/v1/shipments/{shipment_id}/void", None),
        ("POST", f"/api/v1/shipments/{shipment_id}/clone", None),
        ("POST", f"/api/v1/shipments/{shipment_id}/advance-tracking", {"force_exception": False}),
    ]
    for method, path, body in forbidden_calls:
        res = client.request(method, path, headers=viewer_headers, json=body)
        assert res.status_code == 403, f"Expected 403 for {method} {path}, got {res.status_code}"
        assert res.json()["error"]["code"] == "FORBIDDEN"


def test_rbac_driver_can_read_and_advance_tracking_but_forbidden_on_writes(client, db_session, seed_users):
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    driver_headers = auth_headers(client, "driver@shipmentportal.local", "Driver@123")
    wh = _get_default_warehouse(db_session)

    draft_res = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(wh.id, order_reference="DRV-DRAFT"),
    )
    assert draft_res.status_code == 201
    draft_id = draft_res.json()["id"]

    booked_res = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh.id,
            order_reference="DRV-BOOKED",
            book_now=True,
            carrier_code="fedex",
            service_level="FedEx Ground",
        ),
    )
    assert booked_res.status_code == 201
    booked_id = booked_res.json()["id"]

    # Driver allowed on reads, export, label PDF, and advance-tracking
    assert client.get("/api/v1/shipments", headers=driver_headers).status_code == 200
    assert client.get("/api/v1/shipments/export", headers=driver_headers).status_code == 200
    assert client.get(f"/api/v1/shipments/{booked_id}", headers=driver_headers).status_code == 200
    label_res = client.get(f"/api/v1/shipments/{booked_id}/label.pdf", headers=driver_headers)
    assert label_res.status_code == 200
    assert label_res.headers["content-type"].startswith("application/pdf")

    adv1 = client.post(f"/api/v1/shipments/{booked_id}/advance-tracking", headers=driver_headers)
    assert adv1.status_code == 200
    assert adv1.json()["status"] == "picked_up"

    adv2 = client.post(f"/api/v1/shipments/{booked_id}/advance-tracking", headers=driver_headers)
    assert adv2.status_code == 200
    assert adv2.json()["status"] == "in_transit"

    adv_exc = client.post(
        f"/api/v1/shipments/{booked_id}/advance-tracking",
        headers=driver_headers,
        json={"force_exception": True},
    )
    assert adv_exc.status_code == 200
    assert adv_exc.json()["status"] == "exception"

    # Driver forbidden on quote and write endpoints
    forbidden_calls = [
        (
            "POST",
            "/api/v1/shipments/rates",
            {
                "origin_warehouse_id": str(wh.id),
                "recipient": {"postal_code": "62704", "country": "US", "city": "Springfield", "state": "IL"},
                "parcel": {"weight_kg": "2.00", "length_cm": "20.00", "width_cm": "15.00", "height_cm": "10.00"},
            },
        ),
        ("POST", "/api/v1/shipments", _shipment_payload(wh.id)),
        ("PATCH", f"/api/v1/shipments/{draft_id}", {"order_reference": "BLOCKED"}),
        ("POST", f"/api/v1/shipments/{draft_id}/book", {"carrier_code": "fedex", "service_level": "FedEx Ground"}),
        ("POST", f"/api/v1/shipments/{draft_id}/void", None),
        ("POST", f"/api/v1/shipments/{booked_id}/clone", None),
    ]
    for method, path, body in forbidden_calls:
        res = client.request(method, path, headers=driver_headers, json=body)
        assert res.status_code == 403, f"Expected 403 for {method} {path}, got {res.status_code}"
        assert res.json()["error"]["code"] == "FORBIDDEN"


def test_rbac_manager_can_perform_shipment_writes(client, db_session, seed_users):
    manager_headers = auth_headers(client, "manager@shipmentportal.local", "Manager@123")
    wh = _get_default_warehouse(db_session)

    rate_res = client.post(
        "/api/v1/shipments/rates",
        headers=manager_headers,
        json={
            "origin_warehouse_id": str(wh.id),
            "recipient": {"postal_code": "62704", "country": "US", "city": "Springfield", "state": "IL"},
            "parcel": {"weight_kg": "2.00", "length_cm": "20.00", "width_cm": "15.00", "height_cm": "10.00"},
        },
    )
    assert rate_res.status_code == 200

    draft_res = client.post(
        "/api/v1/shipments",
        headers=manager_headers,
        json=_shipment_payload(wh.id, order_reference="MGR-100"),
    )
    assert draft_res.status_code == 201
    shipment_id = draft_res.json()["id"]

    patch_res = client.patch(
        f"/api/v1/shipments/{shipment_id}",
        headers=manager_headers,
        json={"order_reference": "MGR-101"},
    )
    assert patch_res.status_code == 200

    book_res = client.post(
        f"/api/v1/shipments/{shipment_id}/book",
        headers=manager_headers,
        json={"carrier_code": "fedex", "service_level": "FedEx Ground"},
    )
    assert book_res.status_code == 200

    adv_res = client.post(f"/api/v1/shipments/{shipment_id}/advance-tracking", headers=manager_headers)
    assert adv_res.status_code == 200
    assert adv_res.json()["status"] == "picked_up"

    clone_res = client.post(f"/api/v1/shipments/{shipment_id}/clone", headers=manager_headers)
    assert clone_res.status_code == 201
    cloned_id = clone_res.json()["id"]

    void_res = client.post(f"/api/v1/shipments/{cloned_id}/void", headers=manager_headers)
    assert void_res.status_code == 200
    assert void_res.json()["status"] == "cancelled"


def test_rate_shopping_omits_disabled_carriers_applies_multiplier_and_sorts(client, db_session, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    wh = _get_default_warehouse(db_session)

    rate_req = {
        "origin_warehouse_id": str(wh.id),
        "recipient": {"postal_code": "62704", "country": "us", "city": "Springfield", "state": "IL"},
        "parcel": {"weight_kg": "3.00", "length_cm": "25.00", "width_cm": "20.00", "height_cm": "15.00"},
    }

    all_res = client.post("/api/v1/shipments/rates", headers=dispatcher_headers, json=rate_req)
    assert all_res.status_code == 200
    all_quotes = all_res.json()
    assert {q["carrier_code"] for q in all_quotes} == {"fedex", "ups", "dhl"}
    assert [Decimal(str(q["rate_amount"])) for q in all_quotes] == sorted(
        Decimal(str(q["rate_amount"])) for q in all_quotes
    )

    # Disable UPS and apply 2.00 multiplier to DHL
    assert client.patch("/api/v1/carriers/ups", headers=admin_headers, json={"is_enabled": False}).status_code == 200
    assert (
        client.patch("/api/v1/carriers/dhl", headers=admin_headers, json={"rate_multiplier": "2.00"}).status_code
        == 200
    )

    filtered_res = client.post("/api/v1/shipments/rates", headers=dispatcher_headers, json=rate_req)
    assert filtered_res.status_code == 200
    filtered_quotes = filtered_res.json()
    assert {q["carrier_code"] for q in filtered_quotes} == {"fedex", "dhl"}
    assert [Decimal(str(q["rate_amount"])) for q in filtered_quotes] == sorted(
        Decimal(str(q["rate_amount"])) for q in filtered_quotes
    )

    # DHL rate doubled vs baseline
    baseline_dhl = next(q for q in all_quotes if q["carrier_code"] == "dhl" and q["service_level"] == "DHL Express Economy")
    scaled_dhl = next(q for q in filtered_quotes if q["carrier_code"] == "dhl" and q["service_level"] == "DHL Express Economy")
    assert Decimal(str(scaled_dhl["rate_amount"])) == Decimal(str(baseline_dhl["rate_amount"])) * Decimal("2.00")

    # Missing warehouse -> 404; Inactive warehouse -> 409
    missing_wh_res = client.post(
        "/api/v1/shipments/rates",
        headers=dispatcher_headers,
        json={**rate_req, "origin_warehouse_id": str(uuid.uuid4())},
    )
    assert missing_wh_res.status_code == 404
    assert missing_wh_res.json()["error"]["code"] == "NOT_FOUND"

    wh.is_active = False
    db_session.commit()
    inactive_wh_res = client.post("/api/v1/shipments/rates", headers=dispatcher_headers, json=rate_req)
    assert inactive_wh_res.status_code == 409
    assert inactive_wh_res.json()["error"]["code"] == "WAREHOUSE_INACTIVE"


def test_draft_edit_book_disabled_carrier_and_label_pdf(client, db_session, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    wh_main = _get_default_warehouse(db_session)

    # Create secondary warehouse to test PATCH changing origin_warehouse_id
    wh_sec_res = client.post(
        "/api/v1/warehouses",
        headers=admin_headers,
        json={
            "code": "WH-WEST",
            "name": "West Coast Hub",
            "contact_name": "West Ops",
            "phone": "+1-555-0222",
            "address_line1": "500 Pacific Ave",
            "city": "Oakland",
            "state": "CA",
            "postal_code": "94607",
            "country": "US",
            "is_default": False,
            "is_active": True,
        },
    )
    assert wh_sec_res.status_code == 201
    wh_sec_id = wh_sec_res.json()["id"]

    # Create draft + save_recipient
    create_res = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(wh_main.id, save_recipient=True),
    )
    assert create_res.status_code == 201
    draft = create_res.json()
    shipment_id = draft["id"]
    assert draft["status"] == "draft"
    assert draft["shipment_number"].startswith("SHP-")
    assert draft["tracking_number"] is None
    assert draft["origin_snapshot"]["city"] == "Austin"
    assert draft["recipient_snapshot"]["country"] == "US"
    assert len(draft["events"]) == 1
    assert draft["events"][0]["category"] == "audit"
    assert db_session.query(RecipientAddress).count() == 1

    # Label PDF rejected for draft
    draft_pdf = client.get(f"/api/v1/shipments/{shipment_id}/label.pdf", headers=dispatcher_headers)
    assert draft_pdf.status_code == 409
    assert draft_pdf.json()["error"]["code"] == "INVALID_STATE_TRANSITION"

    # Update draft fields & switch warehouse
    patch_res = client.patch(
        f"/api/v1/shipments/{shipment_id}",
        headers=dispatcher_headers,
        json={
            "origin_warehouse_id": wh_sec_id,
            "order_reference": "ORD-1001-REV2",
            "weight_kg": "4.25",
        },
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["order_reference"] == "ORD-1001-REV2"
    assert Decimal(str(updated["weight_kg"])) == Decimal("4.25")
    assert updated["origin_snapshot"]["city"] == "Oakland"
    assert len(updated["events"]) == 2

    # Explicit null on non-nullable field -> 422
    null_patch = client.patch(
        f"/api/v1/shipments/{shipment_id}",
        headers=dispatcher_headers,
        json={"weight_kg": None},
    )
    assert null_patch.status_code == 422
    assert null_patch.json()["error"]["code"] == "VALIDATION_ERROR"

    # Disable UPS and attempt to book with disabled carrier -> 409 CARRIER_DISABLED
    assert client.patch("/api/v1/carriers/ups", headers=admin_headers, json={"is_enabled": False}).status_code == 200
    disabled_book = client.post(
        f"/api/v1/shipments/{shipment_id}/book",
        headers=dispatcher_headers,
        json={"carrier_code": "ups", "service_level": "UPS Ground"},
    )
    assert disabled_book.status_code == 409
    assert disabled_book.json()["error"]["code"] == "CARRIER_DISABLED"

    # Unknown carrier -> 404 CARRIER_NOT_FOUND
    unknown_book = client.post(
        f"/api/v1/shipments/{shipment_id}/book",
        headers=dispatcher_headers,
        json={"carrier_code": "unknown", "service_level": "Standard"},
    )
    assert unknown_book.status_code == 404
    assert unknown_book.json()["error"]["code"] == "CARRIER_NOT_FOUND"

    # Book with enabled FedEx
    book_res = client.post(
        f"/api/v1/shipments/{shipment_id}/book",
        headers=dispatcher_headers,
        json={"carrier_code": "fedex", "service_level": "FedEx 2Day"},
    )
    assert book_res.status_code == 200
    booked = book_res.json()
    assert booked["status"] == "label_created"
    assert booked["carrier_code"] == "fedex"
    assert booked["service_level"] == "FedEx 2Day"
    assert booked["tracking_number"].startswith("FDX-")
    assert Decimal(str(booked["rate_amount"])) > Decimal("0")
    assert booked["booked_at"] is not None
    assert booked["estimated_delivery_at"] is not None
    assert any(e["category"] == "tracking" and e["status"] == "label_created" for e in booked["events"])

    # Cannot edit or re-book a non-draft shipment
    edit_booked = client.patch(
        f"/api/v1/shipments/{shipment_id}",
        headers=dispatcher_headers,
        json={"order_reference": "LATE"},
    )
    assert edit_booked.status_code == 409
    assert edit_booked.json()["error"]["code"] == "INVALID_STATE_TRANSITION"

    rebook = client.post(
        f"/api/v1/shipments/{shipment_id}/book",
        headers=dispatcher_headers,
        json={"carrier_code": "fedex", "service_level": "FedEx Ground"},
    )
    assert rebook.status_code == 409
    assert rebook.json()["error"]["code"] == "INVALID_STATE_TRANSITION"

    # Download PDF label
    pdf_res = client.get(f"/api/v1/shipments/{shipment_id}/label.pdf", headers=dispatcher_headers)
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"].startswith("application/pdf")
    assert booked["shipment_number"] in pdf_res.headers["content-disposition"]
    assert pdf_res.content.startswith(b"%PDF-")
    assert pdf_res.content.rstrip().endswith(b"%%EOF")
    assert booked["tracking_number"].encode("utf-8") in pdf_res.content


def test_book_now_validates_fields_and_does_not_save_recipient_on_carrier_failure(
    client, db_session, seed_users
):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    wh = _get_default_warehouse(db_session)

    # book_now without carrier_code/service_level -> 422
    missing_carrier = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(wh.id, book_now=True),
    )
    assert missing_carrier.status_code == 422
    assert missing_carrier.json()["error"]["code"] == "VALIDATION_ERROR"

    # Disable DHL and try book_now + save_recipient -> 409 CARRIER_DISABLED, no recipient saved
    assert client.patch("/api/v1/carriers/dhl", headers=admin_headers, json={"is_enabled": False}).status_code == 200
    failed = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh.id,
            book_now=True,
            save_recipient=True,
            carrier_code="dhl",
            service_level="DHL Express Economy",
        ),
    )
    assert failed.status_code == 409
    assert failed.json()["error"]["code"] == "CARRIER_DISABLED"
    assert db_session.query(Shipment).count() == 0
    assert db_session.query(RecipientAddress).count() == 0


def test_warehouse_update_does_not_mutate_booked_shipment_origin_snapshot(client, db_session, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    wh = _get_default_warehouse(db_session)

    create_res = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh.id,
            book_now=True,
            carrier_code="ups",
            service_level="UPS Ground",
        ),
    )
    assert create_res.status_code == 201
    shipment_id = create_res.json()["id"]
    assert create_res.json()["origin_snapshot"]["address_line1"] == "100 Logistics Way"
    assert create_res.json()["origin_snapshot"]["city"] == "Austin"

    # Mutate warehouse address after booking
    patch_wh = client.patch(
        f"/api/v1/warehouses/{wh.id}",
        headers=admin_headers,
        json={"address_line1": "999 New Highway", "city": "Dallas", "postal_code": "75201"},
    )
    assert patch_wh.status_code == 200

    detail = client.get(f"/api/v1/shipments/{shipment_id}", headers=dispatcher_headers).json()
    assert detail["origin_snapshot"]["address_line1"] == "100 Logistics Way"
    assert detail["origin_snapshot"]["city"] == "Austin"
    assert detail["origin_snapshot"]["postal_code"] == "78701"

    label_pdf = client.get(f"/api/v1/shipments/{shipment_id}/label.pdf", headers=dispatcher_headers).content
    assert b"100 Logistics Way" in label_pdf
    assert b"999 New Highway" not in label_pdf


def test_void_allowed_for_draft_and_label_created_but_rejected_after_pickup(client, db_session, seed_users):
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    wh = _get_default_warehouse(db_session)

    # 1. Void draft
    draft_id = client.post("/api/v1/shipments", headers=dispatcher_headers, json=_shipment_payload(wh.id)).json()["id"]
    void_draft = client.post(f"/api/v1/shipments/{draft_id}/void", headers=dispatcher_headers)
    assert void_draft.status_code == 200
    assert void_draft.json()["status"] == "cancelled"
    assert void_draft.json()["voided_at"] is not None

    # Label unavailable for cancelled
    assert client.get(f"/api/v1/shipments/{draft_id}/label.pdf", headers=dispatcher_headers).status_code == 409

    # 2. Void label_created
    booked_id = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(wh.id, book_now=True, carrier_code="fedex", service_level="FedEx Ground"),
    ).json()["id"]
    void_booked = client.post(f"/api/v1/shipments/{booked_id}/void", headers=dispatcher_headers)
    assert void_booked.status_code == 200
    assert void_booked.json()["status"] == "cancelled"
    assert void_booked.json()["voided_at"] is not None

    # 3. Void after picked_up -> 409 INVALID_STATE_TRANSITION and status unchanged
    picked_id = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(wh.id, book_now=True, carrier_code="fedex", service_level="FedEx Ground"),
    ).json()["id"]
    adv_res = client.post(f"/api/v1/shipments/{picked_id}/advance-tracking", headers=dispatcher_headers)
    assert adv_res.status_code == 200
    assert adv_res.json()["status"] == "picked_up"

    void_picked = client.post(f"/api/v1/shipments/{picked_id}/void", headers=dispatcher_headers)
    assert void_picked.status_code == 409
    assert void_picked.json()["error"]["code"] == "INVALID_STATE_TRANSITION"

    detail = client.get(f"/api/v1/shipments/{picked_id}", headers=dispatcher_headers).json()
    assert detail["status"] == "picked_up"


def test_advance_tracking_full_lifecycle_exception_recovery_and_clone(client, db_session, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    wh = _get_default_warehouse(db_session)

    # Draft cannot advance tracking
    draft_id = client.post("/api/v1/shipments", headers=dispatcher_headers, json=_shipment_payload(wh.id)).json()["id"]
    assert client.post(f"/api/v1/shipments/{draft_id}/advance-tracking", headers=dispatcher_headers).status_code == 409

    # Book and advance through picked_up -> in_transit -> exception -> in_transit -> out_for_delivery -> delivered
    booked = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(wh.id, book_now=True, carrier_code="dhl", service_level="DHL Express Worldwide"),
    ).json()
    sid = booked["id"]

    # Empty body works
    s1 = client.post(f"/api/v1/shipments/{sid}/advance-tracking", headers=dispatcher_headers)
    assert s1.status_code == 200
    assert s1.json()["status"] == "picked_up"

    s2 = client.post(f"/api/v1/shipments/{sid}/advance-tracking", headers=dispatcher_headers, json={})
    assert s2.status_code == 200
    assert s2.json()["status"] == "in_transit"

    s_exc = client.post(
        f"/api/v1/shipments/{sid}/advance-tracking",
        headers=dispatcher_headers,
        json={"force_exception": True},
    )
    assert s_exc.status_code == 200
    assert s_exc.json()["status"] == "exception"

    s_rec = client.post(f"/api/v1/shipments/{sid}/advance-tracking", headers=dispatcher_headers)
    assert s_rec.status_code == 200
    assert s_rec.json()["status"] == "in_transit"

    s_ofd = client.post(f"/api/v1/shipments/{sid}/advance-tracking", headers=dispatcher_headers)
    assert s_ofd.status_code == 200
    assert s_ofd.json()["status"] == "out_for_delivery"

    s_del = client.post(f"/api/v1/shipments/{sid}/advance-tracking", headers=dispatcher_headers)
    assert s_del.status_code == 200
    assert s_del.json()["status"] == "delivered"
    tracking_statuses = [e["status"] for e in s_del.json()["events"] if e["category"] == "tracking"]
    assert tracking_statuses == [
        "label_created",
        "picked_up",
        "in_transit",
        "exception",
        "in_transit",
        "out_for_delivery",
        "delivered",
    ]

    # Delivered cannot advance further
    assert client.post(f"/api/v1/shipments/{sid}/advance-tracking", headers=dispatcher_headers).status_code == 409

    # Clone while warehouse active uses latest active warehouse snapshot
    assert (
        client.patch(f"/api/v1/warehouses/{wh.id}", headers=admin_headers, json={"city": "Round Rock"}).status_code
        == 200
    )
    clone1_res = client.post(f"/api/v1/shipments/{sid}/clone", headers=dispatcher_headers)
    assert clone1_res.status_code == 201
    clone1 = clone1_res.json()
    assert clone1["id"] != sid
    assert clone1["shipment_number"] != booked["shipment_number"]
    assert clone1["status"] == "draft"
    assert clone1["tracking_number"] is None
    assert clone1["carrier_code"] is None
    assert clone1["rate_amount"] is None
    assert clone1["order_reference"] == booked["order_reference"]
    assert clone1["recipient_snapshot"] == booked["recipient_snapshot"]
    assert clone1["origin_snapshot"]["city"] == "Round Rock"

    # Clone when warehouse deactivated falls back to source origin_snapshot
    assert client.patch(f"/api/v1/warehouses/{wh.id}", headers=admin_headers, json={"is_active": False}).status_code == 200
    clone2_res = client.post(f"/api/v1/shipments/{sid}/clone", headers=dispatcher_headers)
    assert clone2_res.status_code == 201
    assert clone2_res.json()["origin_snapshot"]["city"] == "Austin"


def test_listing_filters_q_search_counts_sorting_pagination_and_csv_export(client, db_session, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    viewer_headers = auth_headers(client, "viewer@shipmentportal.local", "Viewer@123")
    wh_main = _get_default_warehouse(db_session)

    wh_sec = client.post(
        "/api/v1/warehouses",
        headers=admin_headers,
        json={
            "code": "WH-NYC",
            "name": "New York Hub",
            "contact_name": "NY Ops",
            "phone": "+1-555-0333",
            "address_line1": "10 Hudson Yards",
            "city": "New York",
            "state": "NY",
            "postal_code": "10001",
            "country": "US",
            "is_default": False,
            "is_active": True,
        },
    ).json()

    # 1. Draft in Denver for Alice
    s1 = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh_main.id,
            order_reference="ALPHA-100",
            recipient=_recipient_payload(contact_name="Alice Walker", city="Denver", state="CO", postal_code="80202"),
        ),
    ).json()

    # 2. Booked FedEx in Seattle for Bob
    s2 = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh_main.id,
            order_reference="BETA-200",
            recipient=_recipient_payload(contact_name="Bob Builder", city="Seattle", state="WA", postal_code="98101"),
            book_now=True,
            carrier_code="fedex",
            service_level="FedEx Ground",
        ),
    ).json()

    # 3. Booked + picked_up UPS in Miami for Carlos from WH-NYC
    s3 = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh_sec["id"],
            order_reference="GAMMA-300",
            recipient=_recipient_payload(contact_name="Carlos Mendez", city="Miami", state="FL", postal_code="33101"),
            weight_kg="10.00",
            book_now=True,
            carrier_code="ups",
            service_level="UPS Next Day Air",
        ),
    ).json()
    assert client.post(f"/api/v1/shipments/{s3['id']}/advance-tracking", headers=dispatcher_headers).status_code == 200

    # 4. Booked + voided DHL in Boston for Diana
    s4 = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh_sec["id"],
            order_reference="DELTA-400",
            recipient=_recipient_payload(contact_name="Diana Prince", city="Boston", state="MA", postal_code="02108"),
            book_now=True,
            carrier_code="dhl",
            service_level="DHL Express Economy",
        ),
    ).json()
    assert client.post(f"/api/v1/shipments/{s4['id']}/void", headers=dispatcher_headers).status_code == 200

    # Backdate s1 and s4 to test date_from / date_to filtering cleanly
    old_dt = datetime(2026, 1, 15, 10, 0, tzinfo=timezone.utc)
    recent_dt = datetime(2026, 12, 4, 15, 30, tzinfo=timezone.utc)
    for row_id, dt in [(s1["id"], old_dt), (s4["id"], old_dt), (s2["id"], recent_dt), (s3["id"], recent_dt)]:
        db_row = db_session.get(Shipment, uuid.UUID(row_id))
        db_row.created_at = dt
    db_session.commit()

    # Unfiltered listing + counts_by_status (all 8 keys present)
    all_list = client.get("/api/v1/shipments", headers=viewer_headers).json()
    assert all_list["total"] == 4
    assert len(all_list["items"]) == 4
    assert set(all_list["counts_by_status"].keys()) == set(ALL_STATUSES)
    assert all_list["counts_by_status"]["draft"] == 1
    assert all_list["counts_by_status"]["label_created"] == 1
    assert all_list["counts_by_status"]["picked_up"] == 1
    assert all_list["counts_by_status"]["cancelled"] == 1
    assert all_list["counts_by_status"]["delivered"] == 0

    # Filtering by status preserves non-status counts_by_status for tab badges
    status_list = client.get("/api/v1/shipments?status=label_created", headers=viewer_headers).json()
    assert status_list["total"] == 1
    assert [i["id"] for i in status_list["items"]] == [s2["id"]]
    assert status_list["counts_by_status"]["draft"] == 1
    assert status_list["counts_by_status"]["picked_up"] == 1

    # Portable q search across shipment_number, tracking_number, order_reference, recipient name, recipient city
    assert [i["id"] for i in client.get(f"/api/v1/shipments?q={s1['shipment_number']}", headers=viewer_headers).json()["items"]] == [s1["id"]]
    assert [i["id"] for i in client.get(f"/api/v1/shipments?q={s2['tracking_number']}", headers=viewer_headers).json()["items"]] == [s2["id"]]
    assert [i["id"] for i in client.get("/api/v1/shipments?q=gamma-300", headers=viewer_headers).json()["items"]] == [s3["id"]]
    assert [i["id"] for i in client.get("/api/v1/shipments?q=diana", headers=viewer_headers).json()["items"]] == [s4["id"]]
    assert [i["id"] for i in client.get("/api/v1/shipments?q=seatt", headers=viewer_headers).json()["items"]] == [s2["id"]]

    # Carrier + Warehouse filters
    assert [i["id"] for i in client.get("/api/v1/shipments?carrier_code=ups", headers=viewer_headers).json()["items"]] == [s3["id"]]
    wh_filtered = client.get(f"/api/v1/shipments?warehouse_id={wh_sec['id']}", headers=viewer_headers).json()
    assert {i["id"] for i in wh_filtered["items"]} == {s3["id"], s4["id"]}

    # Date filters (both YYYY-MM-DD date and ISO datetime)
    date_filtered = client.get(
        "/api/v1/shipments?date_from=2026-12-04&date_to=2026-12-04",
        headers=viewer_headers,
    ).json()
    assert {i["id"] for i in date_filtered["items"]} == {s2["id"], s3["id"]}

    dt_filtered = client.get(
        "/api/v1/shipments?date_from=2026-01-01T00:00:00Z&date_to=2026-01-31T23:59:59Z",
        headers=viewer_headers,
    ).json()
    assert {i["id"] for i in dt_filtered["items"]} == {s1["id"], s4["id"]}

    # Pagination
    p1 = client.get("/api/v1/shipments?page=1&page_size=2&sort_by=created_at&sort_dir=desc", headers=viewer_headers).json()
    p2 = client.get("/api/v1/shipments?page=2&page_size=2&sort_by=created_at&sort_dir=desc", headers=viewer_headers).json()
    assert p1["total"] == 4
    assert len(p1["items"]) == 2
    assert len(p2["items"]) == 2
    assert {i["id"] for i in p1["items"]}.isdisjoint({i["id"] for i in p2["items"]})

    # Sorting by rate_amount asc puts booked rates ordered with NULL rate_amount (draft) last
    rate_sorted = client.get("/api/v1/shipments?sort_by=rate_amount&sort_dir=asc", headers=viewer_headers).json()
    assert rate_sorted["items"][-1]["id"] == s1["id"]
    booked_rates = [Decimal(str(i["rate_amount"])) for i in rate_sorted["items"][:-1]]
    assert booked_rates == sorted(booked_rates)

    # CSV Export honors filters and streams valid CSV
    export_res = client.get(
        "/api/v1/shipments/export?date_from=2026-12-04&date_to=2026-12-04&sort_by=rate_amount&sort_dir=asc",
        headers=viewer_headers,
    )
    assert export_res.status_code == 200
    assert export_res.headers["content-type"].startswith("text/csv")
    assert 'filename="shipments.csv"' in export_res.headers["content-disposition"]

    rows = list(csv.DictReader(io.StringIO(export_res.text)))
    assert len(rows) == 2
    assert [r["shipment_number"] for r in rows] == [s2["shipment_number"], s3["shipment_number"]]
    assert rows[0]["recipient_name"] == "Bob Builder"
    assert rows[0]["recipient_city"] == "Seattle"
    assert rows[0]["tracking_number"] == s2["tracking_number"]

    # Escaped LIKE wildcards: literal '%' does not match unrelated records
    wildcard_res = client.get("/api/v1/shipments?q=%25", headers=viewer_headers).json()
    assert wildcard_res["total"] == 0


def test_shipment_not_found_and_validation_edge_cases(client, db_session, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    wh = _get_default_warehouse(db_session)
    missing_id = uuid.uuid4()

    for method, path, body in [
        ("GET", f"/api/v1/shipments/{missing_id}", None),
        ("PATCH", f"/api/v1/shipments/{missing_id}", {"order_reference": "X"}),
        ("POST", f"/api/v1/shipments/{missing_id}/book", {"carrier_code": "fedex", "service_level": "FedEx Ground"}),
        ("POST", f"/api/v1/shipments/{missing_id}/void", None),
        ("POST", f"/api/v1/shipments/{missing_id}/clone", None),
        ("POST", f"/api/v1/shipments/{missing_id}/advance-tracking", None),
        ("GET", f"/api/v1/shipments/{missing_id}/label.pdf", None),
    ]:
        res = client.request(method, path, headers=dispatcher_headers, json=body)
        assert res.status_code == 404
        assert res.json()["error"]["code"] == "NOT_FOUND"

    # Create draft, clear order_reference via null, reject invalid service level
    draft = client.post("/api/v1/shipments", headers=dispatcher_headers, json=_shipment_payload(wh.id)).json()
    cleared = client.patch(
        f"/api/v1/shipments/{draft['id']}",
        headers=dispatcher_headers,
        json={"order_reference": None},
    )
    assert cleared.status_code == 200
    assert cleared.json()["order_reference"] is None

    bad_service = client.post(
        f"/api/v1/shipments/{draft['id']}/book",
        headers=dispatcher_headers,
        json={"carrier_code": "fedex", "service_level": "Fake Service"},
    )
    assert bad_service.status_code == 422
    assert bad_service.json()["error"]["code"] == "INVALID_SERVICE_LEVEL"

    # Inactive warehouse rejected on create and patch
    inactive_wh = client.post(
        "/api/v1/warehouses",
        headers=admin_headers,
        json={
            "code": "WH-INACT",
            "name": "Inactive Hub",
            "contact_name": "Ops",
            "phone": "+1-555-0444",
            "address_line1": "99 Closed Rd",
            "city": "Reno",
            "state": "NV",
            "postal_code": "89501",
            "country": "US",
            "is_default": False,
            "is_active": False,
        },
    ).json()
    assert (
        client.post(
            "/api/v1/shipments",
            headers=dispatcher_headers,
            json=_shipment_payload(inactive_wh["id"]),
        ).status_code
        == 409
    )
    assert (
        client.patch(
            f"/api/v1/shipments/{draft['id']}",
            headers=dispatcher_headers,
            json={"origin_warehouse_id": inactive_wh["id"]},
        ).status_code
        == 409
    )

    # Query validation bounds
    for bad_query in ("page=0", "page_size=101", "sort_by=invalid", "date_from=not-a-date"):
        bad_list = client.get(f"/api/v1/shipments?{bad_query}", headers=dispatcher_headers)
        assert bad_list.status_code == 422
        assert bad_list.json()["error"]["code"] == "VALIDATION_ERROR"


def test_get_allowed_next_statuses_returns_expected_transitions():
    assert get_allowed_next_statuses("draft") == ["label_created", "cancelled"]
    assert get_allowed_next_statuses("label_created") == ["picked_up", "cancelled"]
    assert get_allowed_next_statuses("picked_up") == ["in_transit"]
    assert get_allowed_next_statuses("in_transit") == ["out_for_delivery", "exception"]
    assert get_allowed_next_statuses("out_for_delivery") == ["exception", "delivered"]
    assert get_allowed_next_statuses("exception") == ["in_transit", "delivered"]
    assert get_allowed_next_statuses("delivered") == []
    assert get_allowed_next_statuses("cancelled") == []
    assert get_allowed_next_statuses("unknown") == []


def test_stats_endpoint_returns_counts_and_total_charges(client, db_session, seed_users):
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    viewer_headers = auth_headers(client, "viewer@shipmentportal.local", "Viewer@123")
    wh = _get_default_warehouse(db_session)

    # Empty state
    empty_res = client.get("/api/v1/shipments/stats", headers=viewer_headers)
    assert empty_res.status_code == 200
    empty_data = empty_res.json()
    assert empty_data["total_shipments"] == 0
    assert set(empty_data["counts_by_status"].keys()) == set(ALL_STATUSES)
    assert all(empty_data["counts_by_status"][s] == 0 for s in ALL_STATUSES)
    assert Decimal(str(empty_data["total_charges"])) == Decimal("0.00")
    assert empty_data["currency"] == "USD"

    # 1. Draft with manual charges -> total_charges = 120.00 + 12.00 = 132.00
    s1 = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh.id,
            base_charge="100.00",
            fuel_surcharge="15.00",
            insurance_fee="5.00",
            tax_amount="12.00",
        ),
    )
    assert s1.status_code == 201

    # 2. Booked shipment with rate_amount fallback -> total_charges = rate_amount
    s2 = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh.id,
            book_now=True,
            carrier_code="fedex",
            service_level="FedEx Ground",
        ),
    )
    assert s2.status_code == 201
    s2_rate = Decimal(str(s2.json()["rate_amount"]))

    # 3. Booked + picked_up with manual charges -> total_charges = 50.00
    s3 = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh.id,
            book_now=True,
            carrier_code="ups",
            service_level="UPS Ground",
            base_charge="50.00",
        ),
    )
    assert s3.status_code == 201
    s3_id = s3.json()["id"]
    assert client.post(f"/api/v1/shipments/{s3_id}/advance-tracking", headers=dispatcher_headers).status_code == 200

    stats_res = client.get("/api/v1/shipments/stats", headers=viewer_headers)
    assert stats_res.status_code == 200
    stats = stats_res.json()
    assert stats["total_shipments"] == 3
    assert set(stats["counts_by_status"].keys()) == set(ALL_STATUSES)
    assert stats["counts_by_status"]["draft"] == 1
    assert stats["counts_by_status"]["label_created"] == 1
    assert stats["counts_by_status"]["picked_up"] == 1
    assert stats["counts_by_status"]["delivered"] == 0
    expected_total = Decimal("132.00") + s2_rate + Decimal("50.00")
    assert Decimal(str(stats["total_charges"])) == expected_total
    assert stats["currency"] == "USD"


def test_new_numbers_endpoint_requires_shipments_write(client, seed_users):
    for email, password in (
        ("admin@shipmentportal.local", "Admin@123"),
        ("manager@shipmentportal.local", "Manager@123"),
        ("dispatcher@shipmentportal.local", "Dispatcher@123"),
    ):
        headers = auth_headers(client, email, password)
        res = client.get("/api/v1/shipments/new-numbers", headers=headers)
        assert res.status_code == 200
        body = res.json()
        assert body["shipment_number"].startswith("SHP-")
        assert len(body["tracking_number"]) >= 8

    for email, password in (
        ("driver@shipmentportal.local", "Driver@123"),
        ("viewer@shipmentportal.local", "Viewer@123"),
    ):
        headers = auth_headers(client, email, password)
        res = client.get("/api/v1/shipments/new-numbers", headers=headers)
        assert res.status_code == 403
        assert res.json()["error"]["code"] == "FORBIDDEN"


def test_track_by_tracking_number_returns_detail_and_404_when_missing(client, db_session, seed_users):
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    viewer_headers = auth_headers(client, "viewer@shipmentportal.local", "Viewer@123")
    driver_headers = auth_headers(client, "driver@shipmentportal.local", "Driver@123")
    wh = _get_default_warehouse(db_session)

    booked = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh.id,
            book_now=True,
            carrier_code="fedex",
            service_level="FedEx 2Day",
        ),
    )
    assert booked.status_code == 201
    shipment = booked.json()
    tracking_no = shipment["tracking_number"]

    exact_res = client.get(f"/api/v1/shipments/track/{tracking_no}", headers=viewer_headers)
    assert exact_res.status_code == 200
    assert exact_res.json()["id"] == shipment["id"]
    assert exact_res.json()["tracking_number"] == tracking_no
    assert len(exact_res.json()["events"]) == 2

    lower_res = client.get(f"/api/v1/shipments/track/{tracking_no.lower()}", headers=driver_headers)
    assert lower_res.status_code == 200
    assert lower_res.json()["id"] == shipment["id"]

    missing_res = client.get("/api/v1/shipments/track/FDX-DOESNOTEXIST", headers=viewer_headers)
    assert missing_res.status_code == 404
    assert missing_res.json()["error"]["code"] == "NOT_FOUND"


def test_patch_status_allows_driver_valid_transition_and_rejects_invalid_with_409(
    client, db_session, seed_users
):
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    driver_headers = auth_headers(client, "driver@shipmentportal.local", "Driver@123")
    viewer_headers = auth_headers(client, "viewer@shipmentportal.local", "Viewer@123")
    wh = _get_default_warehouse(db_session)

    # 1. Viewer cannot update status
    booked = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh.id,
            book_now=True,
            carrier_code="fedex",
            service_level="FedEx Ground",
        ),
    ).json()
    sid = booked["id"]

    viewer_res = client.patch(
        f"/api/v1/shipments/{sid}/status",
        headers=viewer_headers,
        json={"status": "picked_up"},
    )
    assert viewer_res.status_code == 403
    assert viewer_res.json()["error"]["code"] == "FORBIDDEN"

    # 2. Driver performs valid transition label_created -> picked_up
    pickup_res = client.patch(
        f"/api/v1/shipments/{sid}/status",
        headers=driver_headers,
        json={
            "status": "picked_up",
            "location": "Austin Dock 4",
            "description": "Picked up by driver",
        },
    )
    assert pickup_res.status_code == 200
    pickup_data = pickup_res.json()
    assert pickup_data["status"] == "picked_up"
    assert pickup_data["events"][-1]["category"] == "tracking"
    assert pickup_data["events"][-1]["status"] == "picked_up"
    assert pickup_data["events"][-1]["location"] == "Austin Dock 4"
    assert pickup_data["events"][-1]["description"] == "Picked up by driver"

    # Advance to delivered via valid steps
    assert (
        client.patch(f"/api/v1/shipments/{sid}/status", headers=driver_headers, json={"status": "in_transit"}).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/v1/shipments/{sid}/status", headers=driver_headers, json={"status": "out_for_delivery"}
        ).status_code
        == 200
    )
    assert (
        client.patch(f"/api/v1/shipments/{sid}/status", headers=driver_headers, json={"status": "delivered"}).status_code
        == 200
    )

    # 3. Illegal transition delivered -> in_transit returns 409 INVALID_STATE_TRANSITION
    illegal_res = client.patch(
        f"/api/v1/shipments/{sid}/status",
        headers=driver_headers,
        json={"status": "in_transit"},
    )
    assert illegal_res.status_code == 409
    assert illegal_res.json()["error"]["code"] == "INVALID_STATE_TRANSITION"
    assert client.get(f"/api/v1/shipments/{sid}", headers=driver_headers).json()["status"] == "delivered"

    # 4. Transition to cancelled sets voided_at
    draft = client.post("/api/v1/shipments", headers=dispatcher_headers, json=_shipment_payload(wh.id)).json()
    cancel_res = client.patch(
        f"/api/v1/shipments/{draft['id']}/status",
        headers=dispatcher_headers,
        json={"status": "cancelled"},
    )
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "cancelled"
    assert cancel_res.json()["voided_at"] is not None

    # 5. Missing shipment -> 404
    missing_res = client.patch(
        f"/api/v1/shipments/{uuid.uuid4()}/status",
        headers=driver_headers,
        json={"status": "picked_up"},
    )
    assert missing_res.status_code == 404
    assert missing_res.json()["error"]["code"] == "NOT_FOUND"


def test_delete_shipment_allowed_for_admin_and_manager_only(client, db_session, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    manager_headers = auth_headers(client, "manager@shipmentportal.local", "Manager@123")
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    driver_headers = auth_headers(client, "driver@shipmentportal.local", "Driver@123")
    viewer_headers = auth_headers(client, "viewer@shipmentportal.local", "Viewer@123")
    wh = _get_default_warehouse(db_session)

    s_admin = client.post("/api/v1/shipments", headers=dispatcher_headers, json=_shipment_payload(wh.id)).json()["id"]
    s_mgr = client.post("/api/v1/shipments", headers=dispatcher_headers, json=_shipment_payload(wh.id)).json()["id"]

    # Dispatcher, Driver, Viewer receive 403 FORBIDDEN
    for headers in (dispatcher_headers, driver_headers, viewer_headers):
        res = client.delete(f"/api/v1/shipments/{s_admin}", headers=headers)
        assert res.status_code == 403
        assert res.json()["error"]["code"] == "FORBIDDEN"

    # Admin deletes -> 204 and subsequent GET -> 404
    del_admin = client.delete(f"/api/v1/shipments/{s_admin}", headers=admin_headers)
    assert del_admin.status_code == 204
    assert del_admin.content == b""
    assert db_session.query(ShipmentEvent).filter_by(shipment_id=uuid.UUID(s_admin)).count() == 0
    get_after_admin = client.get(f"/api/v1/shipments/{s_admin}", headers=admin_headers)
    assert get_after_admin.status_code == 404
    assert get_after_admin.json()["error"]["code"] == "NOT_FOUND"

    # Manager deletes -> 204 and subsequent GET -> 404
    del_mgr = client.delete(f"/api/v1/shipments/{s_mgr}", headers=manager_headers)
    assert del_mgr.status_code == 204
    get_after_mgr = client.get(f"/api/v1/shipments/{s_mgr}", headers=manager_headers)
    assert get_after_mgr.status_code == 404

    # Deleting missing shipment -> 404
    del_missing = client.delete(f"/api/v1/shipments/{uuid.uuid4()}", headers=admin_headers)
    assert del_missing.status_code == 404
    assert del_missing.json()["error"]["code"] == "NOT_FOUND"


def test_create_shipment_validates_delivery_date_and_recomputes_volumetric_and_charges(
    client, db_session, seed_users
):
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    wh = _get_default_warehouse(db_session)

    # Reject delivery_date < shipment_date (422)
    bad_dates = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh.id,
            shipment_date="2026-12-10",
            delivery_date="2026-12-05",
        ),
    )
    assert bad_dates.status_code == 422
    assert bad_dates.json()["error"]["code"] == "VALIDATION_ERROR"

    # Reject negative charges and packages_count < 1 (422)
    for invalid_overrides in (
        {"base_charge": "-1.00"},
        {"fuel_surcharge": "-0.01"},
        {"insurance_fee": "-5.00"},
        {"tax_amount": "-2.00"},
        {"packages_count": 0},
        {"shipment_type": "DRONE"},
        {"mode": "SPACE"},
        {"priority": "SUPER"},
    ):
        bad_res = client.post(
            "/api/v1/shipments",
            headers=dispatcher_headers,
            json=_shipment_payload(wh.id, **invalid_overrides),
        )
        assert bad_res.status_code == 422, f"Expected 422 for {invalid_overrides}, got {bad_res.status_code}"
        assert bad_res.json()["error"]["code"] == "VALIDATION_ERROR"

    # Create with enhanced fields and verify recompute() values
    # Volumetric = ((40 * 30 * 20) / 5000) * 3 = 4.8 * 3 = 14.40
    # Subtotal = 100.00 + 15.50 + 4.50 = 120.00; total = 120.00 + 12.00 = 132.00
    created_res = client.post(
        "/api/v1/shipments",
        headers=dispatcher_headers,
        json=_shipment_payload(
            wh.id,
            length_cm="40.00",
            width_cm="30.00",
            height_cm="20.00",
            shipment_type="FREIGHT",
            mode="AIR",
            priority="EXPRESS",
            packages_count=3,
            driver_name="Sam Driver",
            driver_phone="+1-555-7777",
            shipment_date="2026-12-06",
            delivery_date="2026-12-10",
            base_charge="100.00",
            fuel_surcharge="15.50",
            insurance_fee="4.50",
            tax_amount="12.00",
        ),
    )
    assert created_res.status_code == 201
    created = created_res.json()
    assert created["shipment_type"] == "FREIGHT"
    assert created["mode"] == "AIR"
    assert created["priority"] == "EXPRESS"
    assert created["packages_count"] == 3
    assert created["driver_name"] == "Sam Driver"
    assert created["driver_phone"] == "+1-555-7777"
    assert created["shipment_date"] == "2026-12-06"
    assert created["delivery_date"] == "2026-12-10"
    assert Decimal(str(created["volumetric_weight_kg"])) == Decimal("14.40")
    assert Decimal(str(created["subtotal_charges"])) == Decimal("120.00")
    assert Decimal(str(created["total_charges"])) == Decimal("132.00")

    # Summary listing also returns all new fields + computed fields
    listed = client.get("/api/v1/shipments", headers=dispatcher_headers).json()["items"][0]
    assert listed["shipment_type"] == "FREIGHT"
    assert Decimal(str(listed["volumetric_weight_kg"])) == Decimal("14.40")
    assert Decimal(str(listed["total_charges"])) == Decimal("132.00")

    # Partial PATCH rejecting delivery_date < existing shipment_date (422)
    bad_patch_date = client.patch(
        f"/api/v1/shipments/{created['id']}",
        headers=dispatcher_headers,
        json={"delivery_date": "2026-12-01"},
    )
    assert bad_patch_date.status_code == 422
    assert bad_patch_date.json()["error"]["code"] == "VALIDATION_ERROR"

    # Explicit null on non-nullable new fields rejected (422)
    for null_field in ("shipment_type", "mode", "priority", "packages_count", "base_charge"):
        bad_null = client.patch(
            f"/api/v1/shipments/{created['id']}",
            headers=dispatcher_headers,
            json={null_field: None},
        )
        assert bad_null.status_code == 422
        assert bad_null.json()["error"]["code"] == "VALIDATION_ERROR"

    # PATCH updates packages_count and charges and recomputes
    patched_res = client.patch(
        f"/api/v1/shipments/{created['id']}",
        headers=dispatcher_headers,
        json={"packages_count": 4, "base_charge": "200.00"},
    )
    assert patched_res.status_code == 200
    patched = patched_res.json()
    assert Decimal(str(patched["volumetric_weight_kg"])) == Decimal("19.20")
    assert Decimal(str(patched["subtotal_charges"])) == Decimal("220.00")
    assert Decimal(str(patched["total_charges"])) == Decimal("232.00")

    # Clone preserves config fields, clears carrier/rate, and calls recompute()
    cloned_res = client.post(f"/api/v1/shipments/{created['id']}/clone", headers=dispatcher_headers)
    assert cloned_res.status_code == 201
    cloned = cloned_res.json()
    assert cloned["shipment_type"] == "FREIGHT"
    assert cloned["packages_count"] == 4
    assert Decimal(str(cloned["volumetric_weight_kg"])) == Decimal("19.20")
    assert Decimal(str(cloned["total_charges"])) == Decimal("232.00")

    # Book draft with zero itemized charges uses rate_amount fallback via recompute()
    plain_draft = client.post("/api/v1/shipments", headers=dispatcher_headers, json=_shipment_payload(wh.id)).json()
    assert Decimal(str(plain_draft["total_charges"])) == Decimal("0.00")
    booked = client.post(
        f"/api/v1/shipments/{plain_draft['id']}/book",
        headers=dispatcher_headers,
        json={"carrier_code": "fedex", "service_level": "FedEx Ground"},
    )
    assert booked.status_code == 200
    booked_data = booked.json()
    assert Decimal(str(booked_data["total_charges"])) == Decimal(str(booked_data["rate_amount"]))
    assert Decimal(str(booked_data["volumetric_weight_kg"])) == Decimal("1.80")

