# Sub-Project B: Dashboard (`/`), Shipment Creation Enhancements, Status/Delete & `/tracking` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the `/` stats dashboard, `/tracking` lookup page, enhanced shipment creation fields (with live volumetric weight & charge calculations, `localStorage` draft persistence, number preview, and review summary), database `CHECK` constraints + `Shipment.recompute()`, and `PATCH /status` / `DELETE` endpoints and UI controls.

**Architecture:** Extend `Shipment` in `backend/app/shipments/models.py` with 15 columns, 13 `CHECK` constraints, and `recompute()`; migrate via Alembic `0003`; add `/stats`, `/new-numbers`, `/track/{no}`, `PATCH /{id}/status`, and `DELETE /{id}` in `shipments/{schemas,repository,service,router}.py`; and build `DashboardPage.jsx`, `TrackingPage.jsx`, and enhanced `ShipmentCreatePage.jsx` / `ShipmentListPage.jsx` / `ShipmentDetailPage.jsx` in `frontend/src/`.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy 2.0, Alembic, PostgreSQL 18 (`psycopg[binary]`), React 18 (JS), Tailwind CSS v4, React Router v6, `pytest`, `vitest`.

**Spec:** `docs/superpowers/specs/2026-12-05-dashboard-tracking-enhancements-design.md`

## Global Constraints

- New static routes `/shipments/stats`, `/shipments/new-numbers`, and `/shipments/track/{tracking_number}` MUST be registered before `/shipments/{shipment_id}`.
- `DELETE /api/v1/shipments/{id}` requires `shipments:delete` (`ADMIN`, `MANAGER` only); `PATCH /api/v1/shipments/{id}/status` requires `any_of=("shipments:status", "shipments:write")` (`ADMIN`, `MANAGER`, `DISPATCHER`, `DRIVER`).
- `Shipment.recompute()` computes `volumetric_weight_kg = ((L * W * H) / 5000) * packages_count`, `subtotal_charges = base_charge + fuel_surcharge + insurance_fee`, and `total_charges = subtotal_charges + tax_amount` (or `rate_amount` fallback when no manual charges).
- Frontend remains plain JavaScript (`.js`/`.jsx`) + Tailwind CSS v4.
- `localStorage` draft persistence on `/shipments/new` uses key `sp_shipment_create_draft` and clears on successful submission.

## Review Focus

- **Route shadowing:** `/shipments/stats`, `/shipments/new-numbers`, and `/shipments/track/{no}` must not be swallowed by `/shipments/{shipment_id}` (`UUID` path param).
- **Date & charge validation:** `delivery_date < shipment_date` and negative charges must fail cleanly with `422` at the API and enforce `CHECK` constraints in the DB.
- **Delete RBAC:** `DISPATCHER`, `DRIVER`, and `VIEWER` must receive `403 FORBIDDEN` on `DELETE /api/v1/shipments/{id}` and never see Delete buttons in the UI.
- **`PATCH /status` state machine:** Direct status update must reject illegal transitions (e.g., `delivered -> in_transit`) with `409 INVALID_STATE_TRANSITION` and set `voided_at` when transitioning to `cancelled`.
- **`localStorage` draft isolation:** Draft restoration must only occur on `/shipments/new` (never overwrite `/shipments/:id/edit` draft data) and must clear upon successful API creation/booking.

---

### Task 1: `Shipment` Enhancements, `CHECK` Constraints, `recompute()` & Migration `0003`

**Files:**
- Modify: `backend/app/shipments/models.py`
- Create: `backend/alembic/versions/0003_shipment_enhancements.py`
- Modify: `backend/tests/test_models.py`

**Interfaces:**
- Produces:
  - `Shipment` columns (`shipment_type`, `mode`, `priority`, `packages_count`, `volumetric_weight_kg`, `driver_name`, `driver_phone`, `shipment_date`, `delivery_date`, `base_charge`, `fuel_surcharge`, `insurance_fee`, `tax_amount`, `subtotal_charges`, `total_charges`), 13 `CheckConstraint`s in `__table_args__`, and `Shipment.recompute(self) -> None`.

- [ ] **Step 1: Add failing tests in `backend/tests/test_models.py`**
  - `test_shipment_recompute_calculates_volumetric_and_charges`: verifies `((40*30*20)/5000)*3 = Decimal("14.40")`, `subtotal_charges`, `total_charges`, and `rate_amount` fallback.
  - `test_shipment_check_constraints_reject_invalid_values`: verifies `IntegrityError` when `packages_count=0`, `base_charge=Decimal("-1.00")`, or `delivery_date < shipment_date`.
  - Update `test_alembic_upgrade_creates_all_seven_tables` (or add `test_alembic_0003_adds_shipment_columns_and_constraints`) to verify `0003` upgrade/downgrade cleanly.
- [ ] **Step 2: Run `.\.venv\Scripts\python.exe -m pytest tests/test_models.py -v` -> verify RED failure**
- [ ] **Step 3: Update `backend/app/shipments/models.py`, create `0003_shipment_enhancements.py`, and run `alembic upgrade head` on PostgreSQL 18 `shipment` DB**
- [ ] **Step 4: Run `.\.venv\Scripts\python.exe -m pytest tests/test_models.py -v` -> verify GREEN and commit**

---

### Task 2: Backend `/stats`, `/new-numbers`, `/track/{no}`, `PATCH /status`, `DELETE` & Schema Updates

**Files:**
- Modify: `backend/app/shipments/state_machine.py`
- Modify: `backend/app/shipments/schemas.py`
- Modify: `backend/app/shipments/repository.py`
- Modify: `backend/app/shipments/service.py`
- Modify: `backend/app/shipments/router.py`
- Modify: `backend/tests/test_shipments.py`

**Interfaces:**
- Produces:
  - `get_allowed_next_statuses(current_status: str) -> list[str]` in `state_machine.py`
  - `GET /api/v1/shipments/stats` (`shipments:read`)
  - `GET /api/v1/shipments/new-numbers` (`shipments:write`)
  - `GET /api/v1/shipments/track/{tracking_number}` (`shipments:read`)
  - `PATCH /api/v1/shipments/{shipment_id}/status` (`any_of=("shipments:status", "shipments:write")`)
  - `DELETE /api/v1/shipments/{shipment_id}` (`shipments:delete`)
  - Updated `ShipmentCreate`, `ShipmentUpdate`, `ShipmentSummaryOut`, `ShipmentDetailOut` including new fields & `recompute()` call on create/update/book.

- [ ] **Step 1: Write failing tests in `backend/tests/test_shipments.py`**
  - `test_stats_endpoint_returns_counts_and_total_charges`
  - `test_new_numbers_endpoint_requires_shipments_write`
  - `test_track_by_tracking_number_returns_detail_and_404_when_missing`
  - `test_patch_status_allows_driver_valid_transition_and_rejects_invalid_with_409`
  - `test_delete_shipment_allowed_for_admin_and_manager_only`
  - `test_create_shipment_validates_delivery_date_and_recomputes_volumetric_and_charges`
- [ ] **Step 2: Run `.\.venv\Scripts\python.exe -m pytest tests/test_shipments.py -v` -> verify RED failure**
- [ ] **Step 3: Implement `state_machine.py`, `schemas.py`, `repository.py`, `service.py`, and `router.py` updates**
- [ ] **Step 4: Run full backend test suite `.\.venv\Scripts\python.exe -m pytest -v` -> ALL PASS and commit**

---

### Task 3: Frontend `DashboardPage` (`/`), `TrackingPage` (`/tracking`) & `AppShell` Nav

**Files:**
- Create: `frontend/src/pages/DashboardPage.jsx`
- Create: `frontend/src/pages/TrackingPage.jsx`
- Modify: `frontend/src/components/AppShell.jsx`
- Modify: `frontend/src/App.jsx`
- Create: `frontend/tests/DashboardTracking.test.jsx`
- Modify: `frontend/tests/AuthSettings.test.jsx` (if `/` redirect test expects `/shipments` vs `DashboardPage` after login)

**Interfaces:**
- Consumes: `GET /api/v1/shipments/stats`, `GET /api/v1/shipments/track/{tracking_number}`, `StatusBadge`, `CarrierBadge`, `RoleGuard`, `useAuth()`.

- [ ] **Step 1: Write failing tests in `frontend/tests/DashboardTracking.test.jsx`**
  - `DashboardPage` fetches `/shipments/stats`, displays total shipments, formatted total charges, and clickable status cards linking to `/shipments?status=...`.
  - `TrackingPage` submits tracking number to `GET /shipments/track/{no}`, renders status, carrier, route summary, and tracking timeline, and handles `404` cleanly.
- [ ] **Step 2: Run `npm test` -> verify RED failure**
- [ ] **Step 3: Implement `DashboardPage.jsx`, `TrackingPage.jsx`, update `AppShell.jsx` & `App.jsx` (`/` -> `DashboardPage`, `/tracking` -> `TrackingPage`)**
- [ ] **Step 4: Run `npm test` and `npm run build` -> ALL PASS and commit**

---

### Task 4: Frontend Shipment Creation Enhancements, Status Update & Delete Controls

**Files:**
- Modify: `frontend/src/pages/ShipmentCreatePage.jsx`
- Modify: `frontend/src/pages/ShipmentListPage.jsx`
- Modify: `frontend/src/pages/ShipmentDetailPage.jsx`
- Modify: `frontend/tests/ShipmentList.test.jsx`
- Modify: `frontend/tests/ShipmentCreateDetail.test.jsx`

**Interfaces:**
- Consumes: `GET /shipments/new-numbers`, `PATCH /shipments/{id}/status`, `DELETE /shipments/{id}`, `localStorage` key `sp_shipment_create_draft`.

- [ ] **Step 1: Write failing tests in `ShipmentList.test.jsx` and `ShipmentCreateDetail.test.jsx`**
  - `ShipmentCreatePage` fetches `/shipments/new-numbers`, updates live volumetric weight `((L*W*H/5000)*packages)` and live charge subtotal/total, saves/restores/clears `sp_shipment_create_draft` in `localStorage` on `/shipments/new` (not `/edit`), and opens Review Summary before submitting.
  - `ShipmentListPage` and `ShipmentDetailPage` show `Delete` only for `shipments:delete` (`ADMIN`/`MANAGER`), confirm via `ConfirmDialog`, and call `DELETE /shipments/{id}`.
  - `ShipmentDetailPage` shows direct status selector + `Update Status` for `shipments:status` / `shipments:write` calling `PATCH /shipments/{id}/status`.
- [ ] **Step 2: Run `npm test` -> verify RED failure**
- [ ] **Step 3: Implement updates in `ShipmentCreatePage.jsx`, `ShipmentListPage.jsx`, and `ShipmentDetailPage.jsx`**
- [ ] **Step 4: Run `npm test`, `npm run build`, and backend `pytest -v` -> ALL PASS and commit**
