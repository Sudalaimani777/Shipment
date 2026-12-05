# Sub-Project B: Dashboard (`/`), Shipment Creation Enhancements, Status/Delete & `/tracking` — Design Specification

**Date:** 2026-12-05  
**Status:** Draft for User Review  
**Branch:** `feat/shipment-portal`  
**Parent Spec:** `docs/superpowers/specs/2026-12-04-shipment-portal-design.md`

---

## 1. Purpose & Scope
Add the **Dashboard Overview (`/`)**, **Standalone Tracking Lookup (`/tracking`)**, **Shipment Creation Enhancements** (new classification/driver/schedule/charge fields, preview numbers, live volumetric weight & charge calculations, `localStorage` draft saving, review summary), **Database `CHECK` constraints + `Shipment.recompute()`**, and **Direct Status Update (`PATCH /status`) / Delete (`DELETE`)** endpoints and UI controls.

This is **Sub-project B** in the A → B → C roadmap (following Sub-project A's 5-role permission RBAC).

---

## 2. Data Model, `recompute()`, & DB Check Constraints (`0003_shipment_enhancements.py`)

### 2.1 New Columns on `shipments`
All new columns provide safe defaults or nullability so existing records and tests remain valid:
- `shipment_type` (`VARCHAR(32)`, NOT NULL, DEFAULT `'PARCEL'` — `PARCEL` | `FREIGHT` | `LTL` | `FTL`)
- `mode` (`VARCHAR(32)`, NOT NULL, DEFAULT `'ROAD'` — `ROAD` | `AIR` | `SEA` | `RAIL`)
- `priority` (`VARCHAR(20)`, NOT NULL, DEFAULT `'STANDARD'` — `STANDARD` | `EXPRESS` | `URGENT`)
- `packages_count` (`INTEGER`, NOT NULL, DEFAULT `1`)
- `volumetric_weight_kg` (`NUMERIC(10, 2)`, NOT NULL, DEFAULT `0.00`)
- `driver_name` (`VARCHAR(120)`, NULLABLE)
- `driver_phone` (`VARCHAR(40)`, NULLABLE)
- `shipment_date` (`DATE`, NULLABLE)
- `delivery_date` (`DATE`, NULLABLE)
- `base_charge` (`NUMERIC(10, 2)`, NOT NULL, DEFAULT `0.00`)
- `fuel_surcharge` (`NUMERIC(10, 2)`, NOT NULL, DEFAULT `0.00`)
- `insurance_fee` (`NUMERIC(10, 2)`, NOT NULL, DEFAULT `0.00`)
- `tax_amount` (`NUMERIC(10, 2)`, NOT NULL, DEFAULT `0.00`)
- `subtotal_charges` (`NUMERIC(10, 2)`, NOT NULL, DEFAULT `0.00`)
- `total_charges` (`NUMERIC(10, 2)`, NOT NULL, DEFAULT `0.00`)

### 2.2 Database-Level `CHECK` Constraints
Enforced in both `Shipment.__table_args__` and Alembic migration `0003_shipment_enhancements.py`:
- `ck_shipments_weight_positive`: `weight_kg > 0`
- `ck_shipments_length_positive`: `length_cm > 0`
- `ck_shipments_width_positive`: `width_cm > 0`
- `ck_shipments_height_positive`: `height_cm > 0`
- `ck_shipments_packages_positive`: `packages_count >= 1`
- `ck_shipments_volumetric_nonneg`: `volumetric_weight_kg >= 0`
- `ck_shipments_base_charge_nonneg`: `base_charge >= 0`
- `ck_shipments_fuel_surcharge_nonneg`: `fuel_surcharge >= 0`
- `ck_shipments_insurance_fee_nonneg`: `insurance_fee >= 0`
- `ck_shipments_tax_amount_nonneg`: `tax_amount >= 0`
- `ck_shipments_subtotal_nonneg`: `subtotal_charges >= 0`
- `ck_shipments_total_nonneg`: `total_charges >= 0`
- `ck_shipments_delivery_after_ship_date`: `delivery_date IS NULL OR shipment_date IS NULL OR delivery_date >= shipment_date`

### 2.3 Server-Side `Shipment.recompute()`
Method on `Shipment` ORM model invoked on create, update, and book:
- `volumetric_weight_kg = (((length_cm * width_cm * height_cm) / Decimal("5000")) * packages_count).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)`
- `subtotal_charges = (base_charge + fuel_surcharge + insurance_fee).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)`
- `total_charges`:
  - If `subtotal_charges > 0 or tax_amount > 0`: `(subtotal_charges + tax_amount).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)`
  - Else if `rate_amount` is set (`> 0`): `rate_amount`
  - Else: `Decimal("0.00")`

---

## 3. Backend API Additions (`/api/v1/shipments/...`)

*(All new static routes `/shipments/stats`, `/shipments/new-numbers`, and `/shipments/track/{tracking_number}` MUST be registered before `/shipments/{shipment_id}`.)*

1. **`GET /api/v1/shipments/stats`** (`require_permissions("shipments:read")`):
   - Returns `{ total_shipments: int, counts_by_status: dict[str, int], total_charges: Decimal, currency: "USD" }`.
2. **`GET /api/v1/shipments/new-numbers`** (`require_permissions("shipments:write")`):
   - Returns `{ shipment_number: str, tracking_number: str }` preview strings.
3. **`GET /api/v1/shipments/track/{tracking_number}`** (`require_permissions("shipments:read")`):
   - Case-insensitive/exact lookup on `Shipment.tracking_number`; returns `ShipmentDetailOut` or `404 NOT_FOUND`.
4. **`PATCH /api/v1/shipments/{shipment_id}/status`** (`require_permissions(any_of=("shipments:status", "shipments:write"))`):
   - Body: `{ status: str, location?: str, description?: str }`.
   - Validates via `validate_transition(shipment.status, target_status)` (`409 INVALID_STATE_TRANSITION` if disallowed).
   - Updates `shipment.status` (and `voided_at` if transitioning to `cancelled`), appends a `tracking` event in `shipment_events`, and returns `ShipmentDetailOut`.
5. **`DELETE /api/v1/shipments/{shipment_id}`** (`require_permissions("shipments:delete")` — `ADMIN`, `MANAGER`):
   - Deletes shipment (cascades `shipment_events`) and returns `204 No Content` (`404 NOT_FOUND` if missing).
6. **Validation on `ShipmentCreate` / `ShipmentUpdate`:**
   - Validate `delivery_date >= shipment_date` when both are provided (`422 VALIDATION_ERROR`).
   - Validate `packages_count >= 1` and all charge fields `>= 0` (`422`).
   - Accept optional `shipment_number` / `tracking_number`? `shipment_number` continues to be generated server-side cleanly (or optional unique override if desired, defaulting to generated), while `recompute()` runs automatically on create/update/book.

---

## 4. Frontend Additions & Changes

### 4.1 Navigation (`AppShell.jsx` & `App.jsx`)
- `/` renders `DashboardPage` (replacing `<Navigate to="/shipments" />`).
- `/tracking` renders `TrackingPage`.
- `AppShell.jsx` nav links: `Dashboard` (`/`), `Shipments` (`/shipments`), `Tracking` (`/tracking`), `+ New Shipment` (`/shipments/new`, gated by `shipments:write`), `Settings` (`/settings`).

### 4.2 `DashboardPage.jsx` (`/`)
- Fetches `GET /api/v1/shipments/stats`.
- Displays KPI summary cards (`Total Shipments`, `Total Charges`, `In Transit`, `Exceptions / Delivered`) and a grid of status count cards (`draft`..`cancelled`), each linking to `/shipments?status=<status>`.
- Quick action links to `/shipments`, `/tracking`, and `/shipments/new` (gated by `shipments:write`).

### 4.3 `TrackingPage.jsx` (`/tracking`)
- Search input + "Track Shipment" button calling `GET /api/v1/shipments/track/{trackingNumber}`.
- Displays `StatusBadge`, `CarrierBadge`, `shipment_number`, `order_reference`, origin/recipient summary, and chronological tracking timeline (`events`), plus link to `/shipments/${shipment.id}`.
- Shows clean `404` "No shipment found for that tracking number" empty/error state.

### 4.4 `ShipmentCreatePage.jsx` (`/shipments/new` & `/shipments/:id/edit`)
- On `/shipments/new`: fetches `GET /api/v1/shipments/new-numbers` to display preview shipment/tracking number badge.
- Adds form controls for `shipment_type`, `mode`, `priority`, `packages_count`, `driver_name`, `driver_phone`, `shipment_date`, `delivery_date`, and charges (`base_charge`, `fuel_surcharge`, `insurance_fee`, `tax_amount`).
- **Live Calculations:** displays real-time `volumetric_weight_kg = ((L × W × H) / 5000) × packages_count` and live `subtotal_charges` / `total_charges` in the summary panel.
- **`localStorage` Draft Persistence:** on `/shipments/new`, persists form state under `sp_shipment_create_draft` (debounced/on-change), shows a "Restored saved local draft" + "Discard Local Draft" control when restored, and clears it upon successful API submit.
- **Review Summary Step:** clicking **Review & Submit** (or **Review & Book**) opens an inline Review Summary panel/modal showing origin, recipient, parcel, volumetric weight, charges, and selected carrier rate before confirming submission.

### 4.5 `ShipmentListPage.jsx` & `ShipmentDetailPage.jsx`
- **Delete (`shipments:delete`):** `ADMIN` and `MANAGER` see a **Delete** button (with `ConfirmDialog` confirmation) calling `DELETE /api/v1/shipments/{id}` on both listing rows and detail header.
- **Direct Status Update (`anyPermission={["shipments:status", "shipments:write"]}`):** `ShipmentDetailPage.jsx` provides a status transition selector + "Update Status" action calling `PATCH /api/v1/shipments/{id}/status` for legal next statuses (alongside `Advance Tracking`).

---

## 5. Verification Scope
- **Backend (`pytest`):** Test `0003` migration upgrade/downgrade, DB `CHECK` constraints (`delivery_date < shipment_date`, negative charges, `packages_count < 1`), `Shipment.recompute()`, `GET /shipments/stats`, `GET /shipments/new-numbers`, `GET /shipments/track/{no}`, `PATCH /shipments/{id}/status` RBAC + `409` invalid transitions, and `DELETE /shipments/{id}` (`ADMIN`/`MANAGER` `204` vs `DISPATCHER`/`DRIVER`/`VIEWER` `403`).
- **Frontend (`vitest`):** Test `DashboardPage`, `TrackingPage`, `ShipmentCreatePage` (live volumetric weight & charges, `localStorage` draft restore/clear, review summary confirmation, new-numbers preview), `ShipmentDetailPage` (`PATCH /status`, `DELETE` gated by `shipments:delete`), and `ShipmentListPage` (`Delete` button gated by `shipments:delete`).
