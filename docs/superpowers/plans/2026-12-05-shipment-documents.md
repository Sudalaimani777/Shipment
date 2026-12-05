# Sub-Project C: Shipment Document Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users upload, list, download, and delete supporting documents on shipments, with role-based permissions and cascade deletion.

**Architecture:** New `backend/app/documents/` package (`models.py`, `schemas.py`, `storage.py`, `repository.py`, `service.py`, `router.py`) mounted under `/api/v1`; files on local disk under `Settings.upload_dir`; Alembic `0004`; frontend Documents section on `ShipmentDetailPage.jsx` and a queued-upload picker on `ShipmentCreatePage.jsx`.

**Tech Stack:** Python 3.12, FastAPI (`UploadFile`, `python-multipart` already installed), SQLAlchemy 2.0, Alembic, PostgreSQL 18, React 18 (JS), Tailwind CSS v4, `pytest`, `vitest`.

**Spec:** `docs/superpowers/specs/2026-12-05-shipment-documents-design.md`

## Global Constraints

- Document types: `COMMERCIAL_INVOICE`, `PACKING_LIST`, `BOL`, `CUSTOMS`, `OTHER` (default `OTHER`).
- Max size `10 * 1024 * 1024` bytes → `413 FILE_TOO_LARGE`; empty → `422 EMPTY_FILE`; content types limited to `application/pdf`, `image/png`, `image/jpeg`, `text/plain`, `text/csv` → otherwise `415 UNSUPPORTED_FILE_TYPE`.
- Storage path: `<upload_dir>/<shipment_id>/<uuid4hex>_<sanitized_name>`; sanitize = basename, replace chars outside `[A-Za-z0-9._-]` with `_`, cap 120 chars, fallback `document`.
- Permissions: list/download `shipments:read`; upload `documents:write`; delete any of `documents:write`, `shipments:delete`.
- `storage_path` is never returned by the API.
- Frontend stays plain JavaScript + Tailwind CSS v4.
- `backend/uploads/` is git-ignored.

## Review Focus

- **Path traversal:** a filename like `../../etc/passwd` or `..\\..\\win.ini` must be stored inside `upload_dir/<shipment_id>/`, and downloads must refuse any resolved path outside `upload_dir`.
- **Cross-shipment access:** `GET /shipments/A/documents/{doc_of_B}/download` and `DELETE` must return `404`, not serve or delete B's file.
- **Orphaned files:** deleting a document or a shipment must remove the file from disk; a failed DB commit after writing must remove the written file.
- **Oversized upload:** a file over 10 MB must be rejected without writing a full file to disk (read in chunks and stop past the limit).
- **Partial upload failure in create flow:** if one queued file fails, the shipment stays saved, the user is told which files failed, and navigation still goes to the detail page.

---

### Task 1: Backend document model, storage, API, and migration `0004`

**Files:**
- Modify: `backend/app/core/config.py` (add `upload_dir: str` defaulting to `<backend>/uploads`)
- Modify: `.gitignore` (add `backend/uploads/`)
- Create: `backend/app/documents/__init__.py`, `models.py`, `schemas.py`, `storage.py`, `repository.py`, `service.py`, `router.py`
- Modify: `backend/app/shipments/models.py` (add `documents` relationship, `cascade="all, delete-orphan"`)
- Modify: `backend/app/shipments/service.py` (on shipment delete, remove the shipment's document files after the DB delete commits)
- Modify: `backend/app/main.py` (mount documents router)
- Create: `backend/alembic/versions/0004_shipment_documents.py`
- Modify: `backend/alembic/env.py` if model imports are needed for metadata
- Modify: `backend/tests/conftest.py` (temporary `upload_dir` fixture, overriding settings)
- Create: `backend/tests/test_documents.py`
- Modify: `backend/tests/test_models.py` (table list now includes `shipment_documents`; `0004` upgrade/downgrade)

**Interfaces:**
- `ShipmentDocument` ORM (`id`, `shipment_id`, `document_type`, `file_name`, `content_type`, `size_bytes`, `storage_path`, `uploaded_by`, `created_at`) with `ck_shipment_documents_size_positive`.
- `storage.sanitize_filename(name: str) -> str`, `storage.save_upload(upload: UploadFile, shipment_id: UUID) -> tuple[str, int]` (relative path, size; raises `AppError` 413/422), `storage.resolve_path(relative: str) -> Path` (raises `AppError(404)` if outside `upload_dir`), `storage.remove_file(relative: str) -> None`, `storage.remove_shipment_dir(shipment_id) -> None`.
- `DocumentOut` schema (no `storage_path`).
- Endpoints per spec Section 4.

- [ ] **Step 1: Write failing tests in `backend/tests/test_documents.py`** covering: upload (`201`) by `ADMIN`/`MANAGER`/`DISPATCHER`; `403` upload/delete for `DRIVER`/`VIEWER`; list and download `200` for all roles; `413` over 10 MB; `415` bad type; `422` empty; `404` unknown shipment; `404` cross-shipment document; sanitized name for `../../evil name!.pdf`; download returns exact bytes and `Content-Disposition`; delete removes file; shipment `DELETE` removes document rows and files; `storage_path` absent from responses. Update `test_models.py` for `0004`.
- [ ] **Step 2: Run** `.\.venv\Scripts\python.exe -m pytest tests/test_documents.py tests/test_models.py -v` → RED.
- [ ] **Step 3: Implement** the package, relationship, migration, config, router mount, and shipment-delete file cleanup.
- [ ] **Step 4: Run** full `pytest -v` → all pass, zero warnings; run `.\.venv\Scripts\alembic.exe upgrade head` against local PostgreSQL 18.
- [ ] **Step 5: Commit** `feat(documents): add shipment document storage, API, and migration 0004`.

---

### Task 2: Frontend Documents section and create-flow uploads

**Files:**
- Create: `frontend/src/components/DocumentsPanel.jsx`
- Create: `frontend/src/utils/documents.js` (`DOCUMENT_TYPES`, `MAX_DOCUMENT_BYTES`, `ALLOWED_DOCUMENT_TYPES`, `validateDocumentFile(file) -> string | null`, `formatBytes(n)`)
- Modify: `frontend/src/pages/ShipmentDetailPage.jsx` (render `DocumentsPanel`)
- Modify: `frontend/src/pages/ShipmentCreatePage.jsx` (Supporting Documents queue, upload after save, names in Review Summary)
- Create: `frontend/tests/Documents.test.jsx`
- Modify: `frontend/tests/ShipmentCreateDetail.test.jsx` (mock `GET /shipments/{id}/documents` where detail page is rendered)

**Interfaces:**
- `DocumentsPanel({ shipmentId })`: fetches list; Download (all roles) via `apiFetch(..., { rawResponse: true })` + object URL revoked in `finally`; Upload form gated by `permission="documents:write"`; Delete gated by `anyPermission={["documents:write", "shipments:delete"]}` with `ConfirmDialog`; empty state "No documents attached yet."
- Upload uses `FormData` with `file` and `document_type`.

- [ ] **Step 1: Write failing tests** in `Documents.test.jsx`: list renders type/name/size; empty state; Download calls the download URL; `DISPATCHER` sees Upload and Delete; `DRIVER`/`VIEWER` see neither; client rejects >10 MB and `.exe` without calling the API; upload posts `FormData` and refreshes list; delete confirms then calls `DELETE`. In `ShipmentCreateDetail.test.jsx`: queued files upload after `POST /shipments` returns, Review Summary lists file names, and a failed upload shows a toast naming the file while still navigating to the detail page.
- [ ] **Step 2: Run** `npm test` → RED.
- [ ] **Step 3: Implement** utils, `DocumentsPanel`, detail page integration, and create-page queue.
- [ ] **Step 4: Run** `npm test`, `npm run build`, and backend `pytest -v` → all pass.
- [ ] **Step 5: Commit** `feat(frontend): add shipment documents panel and create-flow uploads`.
