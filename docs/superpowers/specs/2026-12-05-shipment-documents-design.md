# Sub-Project C: Shipment Document Management — Design Specification

**Date:** 2026-12-05  
**Status:** Draft for User Review  
**Branch:** `feat/shipment-portal`  
**Parent Spec:** `docs/superpowers/specs/2026-12-04-shipment-portal-design.md`

---

## 1. Purpose & Scope
Let users attach supporting documents (commercial invoices, packing lists, bills of lading, customs forms) to shipments, list them, download them, and delete them, with role-based permissions. Documents are deleted with their parent shipment.

This is **Sub-project C**, the last in the A → B → C roadmap.

---

## 2. Data Model & Migration (`0004_shipment_documents.py`)

### 2.1 `shipment_documents` Table
- `id` (`Uuid(as_uuid=True)`, PK)
- `shipment_id` (`Uuid`, FK → `shipments.id` `ON DELETE CASCADE`, NOT NULL, indexed)
- `document_type` (`VARCHAR(32)`, NOT NULL — `COMMERCIAL_INVOICE` | `PACKING_LIST` | `BOL` | `CUSTOMS` | `OTHER`)
- `file_name` (`VARCHAR(255)`, NOT NULL — sanitized original filename shown to users)
- `content_type` (`VARCHAR(100)`, NOT NULL)
- `size_bytes` (`INTEGER`, NOT NULL, `CHECK (size_bytes > 0)` named `ck_shipment_documents_size_positive`)
- `storage_path` (`VARCHAR(500)`, NOT NULL, UNIQUE — path relative to `upload_dir`)
- `uploaded_by` (`Uuid`, FK → `users.id`, NULLABLE)
- `created_at` (`TIMESTAMPTZ`, NOT NULL)

### 2.2 ORM
- `ShipmentDocument` model in `backend/app/documents/models.py`.
- `Shipment.documents` relationship with `cascade="all, delete-orphan"`, ordered by `created_at`.
- Migration `0004_shipment_documents.py` (`down_revision = "0003_shipment_enhancements"`) creates/drops the table; works on PostgreSQL 18 and SQLite.

---

## 3. File Storage & Safety
- New setting `upload_dir` in `Settings` (env `UPLOAD_DIR`, default `<backend>/uploads`). `backend/uploads/` is git-ignored.
- Files saved as `<upload_dir>/<shipment_id>/<uuid4>_<sanitized_name>`.
- Filename sanitizing: take the basename only, replace anything outside `[A-Za-z0-9._-]` with `_`, cap at 120 characters, fall back to `document` if empty.
- Max file size: **10 MB** (`MAX_DOCUMENT_BYTES = 10 * 1024 * 1024`). Larger files → `413 FILE_TOO_LARGE`. Empty files → `422 EMPTY_FILE`.
- Allowed content types: `application/pdf`, `image/png`, `image/jpeg`, `text/plain`, `text/csv`. Others → `415 UNSUPPORTED_FILE_TYPE`.
- Downloads always resolve the stored path and confirm it stays inside `upload_dir` before serving (path traversal guard).
- Write the file first, then the DB row; if the DB commit fails, remove the written file. On document delete, remove the DB row, then remove the file (a missing file is ignored). On shipment delete, remove the shipment's document files after the DB delete succeeds.

---

## 4. Backend API
New `backend/app/documents/` package following the existing layering (`router.py → service.py → repository.py → models.py`), mounted under `/api/v1`.

| Method & Path | Permission | Result |
| :--- | :--- | :--- |
| `GET /shipments/{shipment_id}/documents` | `shipments:read` | `200` list of `DocumentOut` (`404` if shipment missing) |
| `POST /shipments/{shipment_id}/documents` | `documents:write` | multipart `file` + `document_type` (default `OTHER`) → `201 DocumentOut` |
| `GET /shipments/{shipment_id}/documents/{document_id}/download` | `shipments:read` | `200` file stream with `Content-Disposition: attachment; filename="<file_name>"` |
| `DELETE /shipments/{shipment_id}/documents/{document_id}` | any of `documents:write`, `shipments:delete` | `204` |

- `DocumentOut`: `id`, `shipment_id`, `document_type`, `file_name`, `content_type`, `size_bytes`, `uploaded_by`, `created_at`. (`storage_path` is never exposed.)
- A document ID that belongs to a different shipment returns `404 NOT_FOUND`.
- Uploading to a `cancelled` shipment is allowed (documents are records, not state transitions).
- Who can do what: `ADMIN`, `MANAGER`, `DISPATCHER` upload and delete; `DRIVER` and `VIEWER` list and download only.

---

## 5. Frontend

### 5.1 `ShipmentDetailPage.jsx` — Documents section
- Table of documents: type, file name, size (KB/MB), uploaded date, actions.
- **Download** (all roles) uses `apiFetch(..., { rawResponse: true })` + object URL, revoked in `finally`.
- **Upload** form (gated by `documents:write`): document type select + file input + Upload button. Client-side checks for the 10 MB limit and allowed types before sending.
- **Delete** (gated by `anyPermission={["documents:write", "shipments:delete"]}`) with `ConfirmDialog`.
- Empty state: "No documents attached yet."

### 5.2 `ShipmentCreatePage.jsx` — Supporting Documents
- Optional "Supporting Documents" picker in create mode (`/shipments/new`) and edit mode, queueing files with a type per file and a remove button.
- After the shipment is created or saved, queued files upload one by one to `POST /shipments/{id}/documents`. If any upload fails, the shipment is still saved; the user sees a toast naming the failed files and lands on the detail page where they can retry.
- Queued files are not stored in `localStorage` (only form fields are).
- The Review Summary lists queued file names.

### 5.3 API client
- `apiFetch` already skips the JSON `Content-Type` header for `FormData` bodies, so uploads use `FormData` directly.

---

## 6. Verification Scope
- **Backend (`pytest`):** migration `0004` upgrade/downgrade; upload/list/download/delete; RBAC (`DRIVER`/`VIEWER` get `403` on upload and delete, `200` on list and download); `413`, `415`, `422` cases; cross-shipment document ID → `404`; filename sanitizing; path traversal guard; files removed on document delete and on shipment delete. Tests use a temporary `upload_dir`.
- **Frontend (`vitest`):** Documents section renders list, download, and empty state; upload and delete controls are gated by permission; client-side size/type checks; create flow uploads queued files after creation and reports partial failures.
