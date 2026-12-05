import io
from pathlib import Path
import uuid
from fastapi import UploadFile
from fastapi.testclient import TestClient
import pytest
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from app.core.errors import AppError
from app.documents.models import ShipmentDocument
from app.documents.repository import DocumentRepository
from app.documents.storage import (
    ALLOWED_CONTENT_TYPES,
    MAX_DOCUMENT_BYTES,
    remove_file,
    remove_shipment_dir,
    resolve_path,
    sanitize_filename,
    save_upload,
)
from app.warehouses.models import Warehouse
from tests.conftest import auth_headers


def _create_shipment_via_api(client, headers: dict[str, str], warehouse_id: uuid.UUID) -> str:
    payload = {
        "origin_warehouse_id": str(warehouse_id),
        "order_reference": "ORD-DOC-1001",
        "recipient": {
            "label": "Acme Dock",
            "contact_name": "Jane Doe",
            "phone": "+1-555-0199",
            "email": "jane@example.com",
            "address_line1": "742 Evergreen Terrace",
            "city": "Springfield",
            "state": "IL",
            "postal_code": "62704",
            "country": "US",
        },
        "weight_kg": "2.50",
        "length_cm": "30.00",
        "width_cm": "20.00",
        "height_cm": "15.00",
        "save_recipient": False,
        "book_now": False,
    }
    resp = client.post("/api/v1/shipments", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


def _get_default_warehouse(db_session) -> Warehouse:
    return db_session.query(Warehouse).filter_by(code="WH-MAIN").one()


def test_sanitize_filename_normalizes_paths_special_chars_length_and_fallbacks():
    assert sanitize_filename("../../etc/passwd") == "passwd"
    assert sanitize_filename(r"C:\Users\ops\docs\bill of lading (1).pdf") == "bill_of_lading__1_.pdf"
    assert sanitize_filename("invoice #1 @2026!.pdf") == "invoice__1__2026_.pdf"

    long_name = ("a" * 150) + ".pdf"
    sanitized_long = sanitize_filename(long_name)
    assert len(sanitized_long) <= 120
    assert sanitized_long.replace("_", "").replace(".", "")

    for bad in ("", "   ", ".", "..", "../../../", r"..\..\.."):
        assert sanitize_filename(bad) == "document"


def test_storage_save_resolve_and_remove_helpers(tmp_path):
    upload_root = tmp_path / "uploads"
    shipment_id = uuid.uuid4()

    # Valid save
    upload = UploadFile(file=io.BytesIO(b"%PDF-1.4\nhello"), filename="../my invoice.pdf")
    rel_path, size_bytes = save_upload(upload, shipment_id, upload_root)
    assert size_bytes == len(b"%PDF-1.4\nhello")
    assert rel_path.startswith(f"{shipment_id}/")
    resolved = resolve_path(rel_path, upload_root)
    assert resolved.is_file()
    assert resolved.read_bytes() == b"%PDF-1.4\nhello"

    # Empty file rejected and no file kept
    empty_upload = UploadFile(file=io.BytesIO(b""), filename="empty.pdf")
    with pytest.raises(AppError) as empty_exc:
        save_upload(empty_upload, shipment_id, upload_root)
    assert empty_exc.value.status_code == 422
    assert empty_exc.value.code == "EMPTY_FILE"
    assert len(list((upload_root / str(shipment_id)).iterdir())) == 1

    # Oversize file rejected and partial file cleaned up
    oversize_data = b"x" * (MAX_DOCUMENT_BYTES + 1)
    big_upload = UploadFile(file=io.BytesIO(oversize_data), filename="too-big.pdf")
    with pytest.raises(AppError) as big_exc:
        save_upload(big_upload, shipment_id, upload_root)
    assert big_exc.value.status_code == 413
    assert big_exc.value.code == "FILE_TOO_LARGE"
    assert len(list((upload_root / str(shipment_id)).iterdir())) == 1

    # Path traversal rejected by resolve_path
    for malicious in ("../escape.txt", "../../etc/passwd", "/etc/passwd", "", "."):
        with pytest.raises(AppError) as path_exc:
            resolve_path(malicious, upload_root)
        assert path_exc.value.status_code == 404
        assert path_exc.value.code == "NOT_FOUND"

    # remove_file removes target and ignores missing files
    remove_file(rel_path, upload_root)
    assert not resolved.exists()
    remove_file(rel_path, upload_root)

    # remove_shipment_dir removes directory and all remaining files
    upload2 = UploadFile(file=io.BytesIO(b"abc"), filename="note.txt")
    rel2, _ = save_upload(upload2, shipment_id, upload_root)
    assert resolve_path(rel2, upload_root).is_file()
    remove_shipment_dir(shipment_id, upload_root)
    assert not (upload_root / str(shipment_id)).exists()
    remove_shipment_dir(shipment_id, upload_root)


def test_document_endpoints_require_authentication(client, seed_users):
    shipment_id = uuid.uuid4()
    document_id = uuid.uuid4()

    assert client.get(f"/api/v1/shipments/{shipment_id}/documents").status_code == 401
    assert (
        client.post(
            f"/api/v1/shipments/{shipment_id}/documents",
            files={"file": ("bol.pdf", b"%PDF-1.4", "application/pdf")},
        ).status_code
        == 401
    )
    assert (
        client.get(f"/api/v1/shipments/{shipment_id}/documents/{document_id}/download").status_code
        == 401
    )
    assert client.delete(f"/api/v1/shipments/{shipment_id}/documents/{document_id}").status_code == 401


def test_document_rbac_permissions_for_all_roles(client, db_session, seed_users):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    manager_headers = auth_headers(client, "manager@shipmentportal.local", "Manager@123")
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    driver_headers = auth_headers(client, "driver@shipmentportal.local", "Driver@123")
    viewer_headers = auth_headers(client, "viewer@shipmentportal.local", "Viewer@123")

    warehouse = _get_default_warehouse(db_session)
    shipment_id = _create_shipment_via_api(client, admin_headers, warehouse.id)

    # Dispatcher can upload, read, download, and delete
    disp_upload = client.post(
        f"/api/v1/shipments/{shipment_id}/documents",
        files={"file": ("packing.pdf", b"%PDF-1.4 pack", "application/pdf")},
        data={"document_type": "PACKING_LIST"},
        headers=dispatcher_headers,
    )
    assert disp_upload.status_code == 201
    doc_id = disp_upload.json()["id"]

    # Viewer and Driver can list and download, but are forbidden from upload and delete
    for ro_headers in (viewer_headers, driver_headers):
        assert client.get(f"/api/v1/shipments/{shipment_id}/documents", headers=ro_headers).status_code == 200
        assert (
            client.get(
                f"/api/v1/shipments/{shipment_id}/documents/{doc_id}/download",
                headers=ro_headers,
            ).status_code
            == 200
        )
        assert (
            client.post(
                f"/api/v1/shipments/{shipment_id}/documents",
                files={"file": ("denied.pdf", b"%PDF-1.4", "application/pdf")},
                headers=ro_headers,
            ).status_code
            == 403
        )
        assert (
            client.delete(
                f"/api/v1/shipments/{shipment_id}/documents/{doc_id}",
                headers=ro_headers,
            ).status_code
            == 403
        )

    # Dispatcher can delete (documents:write)
    assert (
        client.delete(
            f"/api/v1/shipments/{shipment_id}/documents/{doc_id}",
            headers=dispatcher_headers,
        ).status_code
        == 204
    )

    # Manager can upload and delete
    mgr_upload = client.post(
        f"/api/v1/shipments/{shipment_id}/documents",
        files={"file": ("customs.txt", b"customs declaration", "text/plain")},
        data={"document_type": "CUSTOMS"},
        headers=manager_headers,
    )
    assert mgr_upload.status_code == 201
    mgr_doc_id = mgr_upload.json()["id"]
    assert (
        client.delete(
            f"/api/v1/shipments/{shipment_id}/documents/{mgr_doc_id}",
            headers=manager_headers,
        ).status_code
        == 204
    )


def test_upload_list_download_and_delete_document_lifecycle(client, db_session, seed_users, upload_dir: Path):
    dispatcher_headers = auth_headers(client, "dispatcher@shipmentportal.local", "Dispatcher@123")
    warehouse = _get_default_warehouse(db_session)
    shipment_id = _create_shipment_via_api(client, dispatcher_headers, warehouse.id)

    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF"
    resp1 = client.post(
        f"/api/v1/shipments/{shipment_id}/documents",
        files={"file": ("../../invoice #1.pdf", pdf_bytes, "application/pdf")},
        data={"document_type": "commercial_invoice"},
        headers=dispatcher_headers,
    )
    assert resp1.status_code == 201, resp1.text
    doc1 = resp1.json()
    assert doc1["shipment_id"] == shipment_id
    assert doc1["document_type"] == "COMMERCIAL_INVOICE"
    assert doc1["file_name"] == "invoice__1.pdf"
    assert doc1["content_type"] == "application/pdf"
    assert doc1["size_bytes"] == len(pdf_bytes)
    assert doc1["uploaded_by"] == str(seed_users["DISPATCHER"].id)
    assert "storage_path" not in doc1

    # Default document_type falls back to OTHER when omitted
    csv_bytes = b"sku,qty\nBOX-1,2\n"
    resp2 = client.post(
        f"/api/v1/shipments/{shipment_id}/documents",
        files={"file": ("manifest.csv", csv_bytes, "text/csv")},
        headers=dispatcher_headers,
    )
    assert resp2.status_code == 201, resp2.text
    doc2 = resp2.json()
    assert doc2["document_type"] == "OTHER"
    assert "storage_path" not in doc2

    # List returns both in chronological order without exposing storage_path
    list_resp = client.get(f"/api/v1/shipments/{shipment_id}/documents", headers=dispatcher_headers)
    assert list_resp.status_code == 200
    items = list_resp.json()
    assert [item["id"] for item in items] == [doc1["id"], doc2["id"]]
    assert all("storage_path" not in item for item in items)

    # Download returns binary payload + headers
    dl_resp = client.get(
        f"/api/v1/shipments/{shipment_id}/documents/{doc1['id']}/download",
        headers=dispatcher_headers,
    )
    assert dl_resp.status_code == 200
    assert dl_resp.content == pdf_bytes
    assert dl_resp.headers["content-type"].startswith("application/pdf")
    assert "invoice__1.pdf" in dl_resp.headers["content-disposition"]

    # Files exist on disk in upload_dir
    shipment_upload_folder = upload_dir / shipment_id
    assert shipment_upload_folder.is_dir()
    assert len(list(shipment_upload_folder.iterdir())) == 2

    # Delete removes DB record and file from disk
    del_resp = client.delete(
        f"/api/v1/shipments/{shipment_id}/documents/{doc1['id']}",
        headers=dispatcher_headers,
    )
    assert del_resp.status_code == 204
    assert len(list(shipment_upload_folder.iterdir())) == 1
    assert (
        client.get(
            f"/api/v1/shipments/{shipment_id}/documents/{doc1['id']}/download",
            headers=dispatcher_headers,
        ).status_code
        == 404
    )


def test_upload_validates_content_types_size_and_document_type(client, db_session, seed_users, upload_dir: Path):
    assert ALLOWED_CONTENT_TYPES == {
        "application/pdf",
        "image/png",
        "image/jpeg",
        "text/plain",
        "text/csv",
    }
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    warehouse = _get_default_warehouse(db_session)
    shipment_id = _create_shipment_via_api(client, admin_headers, warehouse.id)

    # All allowed content types succeed (including charset parameter normalization)
    for idx, (ct, fname) in enumerate(
        [
            ("application/pdf", "a.pdf"),
            ("image/png", "b.png"),
            ("image/jpeg", "c.jpg"),
            ("text/plain; charset=utf-8", "d.txt"),
            ("text/csv", "e.csv"),
        ],
        start=1,
    ):
        r = client.post(
            f"/api/v1/shipments/{shipment_id}/documents",
            files={"file": (fname, f"content-{idx}".encode(), ct)},
            data={"document_type": "BOL"},
            headers=admin_headers,
        )
        assert r.status_code == 201, r.text

    # Unsupported content type -> 415 UNSUPPORTED_FILE_TYPE
    bad_ct = client.post(
        f"/api/v1/shipments/{shipment_id}/documents",
        files={"file": ("payload.exe", b"MZ...", "application/x-msdownload")},
        data={"document_type": "OTHER"},
        headers=admin_headers,
    )
    assert bad_ct.status_code == 415
    assert bad_ct.json()["error"]["code"] == "UNSUPPORTED_FILE_TYPE"

    # Empty file -> 422 EMPTY_FILE
    empty_resp = client.post(
        f"/api/v1/shipments/{shipment_id}/documents",
        files={"file": ("empty.pdf", b"", "application/pdf")},
        headers=admin_headers,
    )
    assert empty_resp.status_code == 422
    assert empty_resp.json()["error"]["code"] == "EMPTY_FILE"

    # Oversize file -> 413 FILE_TOO_LARGE and no partial file left behind
    before_files = set((upload_dir / shipment_id).iterdir())
    big_resp = client.post(
        f"/api/v1/shipments/{shipment_id}/documents",
        files={"file": ("huge.pdf", b"0" * (MAX_DOCUMENT_BYTES + 1), "application/pdf")},
        headers=admin_headers,
    )
    assert big_resp.status_code == 413
    assert big_resp.json()["error"]["code"] == "FILE_TOO_LARGE"
    after_files = set((upload_dir / shipment_id).iterdir())
    assert after_files == before_files

    # Invalid document_type -> 422
    bad_type = client.post(
        f"/api/v1/shipments/{shipment_id}/documents",
        files={"file": ("ok.pdf", b"%PDF-1.4", "application/pdf")},
        data={"document_type": "INVALID_TYPE"},
        headers=admin_headers,
    )
    assert bad_type.status_code == 422


def test_document_endpoints_return_404_for_missing_or_mismatched_resources(
    client, db_session, seed_users, upload_dir: Path
):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    warehouse = _get_default_warehouse(db_session)
    shipment_a = _create_shipment_via_api(client, admin_headers, warehouse.id)
    shipment_b = _create_shipment_via_api(client, admin_headers, warehouse.id)
    missing_id = uuid.uuid4()

    # Non-existent shipment
    assert client.get(f"/api/v1/shipments/{missing_id}/documents", headers=admin_headers).status_code == 404
    assert (
        client.post(
            f"/api/v1/shipments/{missing_id}/documents",
            files={"file": ("a.pdf", b"%PDF-1.4", "application/pdf")},
            headers=admin_headers,
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/v1/shipments/{missing_id}/documents/{missing_id}/download",
            headers=admin_headers,
        ).status_code
        == 404
    )
    assert (
        client.delete(
            f"/api/v1/shipments/{missing_id}/documents/{missing_id}",
            headers=admin_headers,
        ).status_code
        == 404
    )

    # Document belongs to shipment A, requested under shipment B -> 404
    up = client.post(
        f"/api/v1/shipments/{shipment_a}/documents",
        files={"file": ("bol.pdf", b"%PDF-1.4 data", "application/pdf")},
        data={"document_type": "BOL"},
        headers=admin_headers,
    )
    assert up.status_code == 201
    doc_id = up.json()["id"]

    assert (
        client.get(
            f"/api/v1/shipments/{shipment_b}/documents/{doc_id}/download",
            headers=admin_headers,
        ).status_code
        == 404
    )
    assert (
        client.delete(
            f"/api/v1/shipments/{shipment_b}/documents/{doc_id}",
            headers=admin_headers,
        ).status_code
        == 404
    )

    # Missing file on disk -> 404 on download
    doc_row = db_session.query(ShipmentDocument).filter_by(id=uuid.UUID(doc_id)).one()
    (upload_dir / doc_row.storage_path).unlink()
    assert (
        client.get(
            f"/api/v1/shipments/{shipment_a}/documents/{doc_id}/download",
            headers=admin_headers,
        ).status_code
        == 404
    )


def test_delete_shipment_cascades_documents_and_removes_upload_directory(
    client, db_session, seed_users, upload_dir: Path
):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    warehouse = _get_default_warehouse(db_session)
    shipment_id = _create_shipment_via_api(client, admin_headers, warehouse.id)

    for fname in ("doc1.pdf", "doc2.png"):
        ct = "application/pdf" if fname.endswith(".pdf") else "image/png"
        r = client.post(
            f"/api/v1/shipments/{shipment_id}/documents",
            files={"file": (fname, b"binary-payload", ct)},
            headers=admin_headers,
        )
        assert r.status_code == 201

    shipment_dir = upload_dir / shipment_id
    assert shipment_dir.is_dir()
    assert len(list(shipment_dir.iterdir())) == 2
    assert db_session.query(ShipmentDocument).count() == 2

    del_resp = client.delete(f"/api/v1/shipments/{shipment_id}", headers=admin_headers)
    assert del_resp.status_code == 204
    assert db_session.query(ShipmentDocument).count() == 0
    assert not shipment_dir.exists()


def test_upload_cleans_up_disk_file_when_db_save_fails(
    client, db_session, seed_users, upload_dir: Path, monkeypatch
):
    admin_headers = auth_headers(client, "admin@shipmentportal.local", "Admin@123")
    warehouse = _get_default_warehouse(db_session)
    shipment_id = _create_shipment_via_api(client, admin_headers, warehouse.id)

    def fail_integrity(_self, _doc):
        raise IntegrityError("INSERT", {}, Exception("duplicate storage_path"))

    monkeypatch.setattr(DocumentRepository, "save", fail_integrity)
    conflict_resp = client.post(
        f"/api/v1/shipments/{shipment_id}/documents",
        files={"file": ("invoice.pdf", b"%PDF-1.4 payload", "application/pdf")},
        data={"document_type": "COMMERCIAL_INVOICE"},
        headers=admin_headers,
    )
    assert conflict_resp.status_code == 409
    assert conflict_resp.json()["error"]["code"] == "CONFLICT"
    assert db_session.query(ShipmentDocument).count() == 0
    assert list((upload_dir / shipment_id).iterdir()) == []

    def fail_db_error(_self, _doc):
        raise SQLAlchemyError("simulated commit failure")

    monkeypatch.setattr(DocumentRepository, "save", fail_db_error)
    non_raising_client = TestClient(client.app, raise_server_exceptions=False)
    err_resp = non_raising_client.post(
        f"/api/v1/shipments/{shipment_id}/documents",
        files={"file": ("bol.pdf", b"%PDF-1.4 payload", "application/pdf")},
        data={"document_type": "BOL"},
        headers=admin_headers,
    )
    assert err_resp.status_code == 500
    assert err_resp.json()["error"]["code"] == "INTERNAL_ERROR"
    assert db_session.query(ShipmentDocument).count() == 0
    assert list((upload_dir / shipment_id).iterdir()) == []
