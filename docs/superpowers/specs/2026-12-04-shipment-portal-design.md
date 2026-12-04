# Multi-Carrier Shipment Creation & Listing Portal — Design Specification

**Date:** 2026-12-04  
**Status:** Draft for User Review  
**Scope Classification:** Architectural (New Project)

---

## 1. Shared Understanding & Goals

### 1.1 Purpose
Build a single-company internal **Multi-Carrier Shipment Creation & Listing Portal** with separate `backend/` (Python + PostgreSQL) and `frontend/` (React JS + Tailwind CSS) codebases. Internal staff use the portal to create shipments, compare rates across external carriers (FedEx, UPS, DHL), generate downloadable PDF shipping labels, and search, filter, export, and track shipments through their delivery lifecycle.

### 1.2 Operating Constraints & Assumptions
- **Single-Company Tenancy:** One internal organization operates the portal; multi-tenant merchant onboarding and platform billing are out of scope.
- **Mock / Sandbox Carrier Engine (v1):** External carrier APIs are abstracted behind a `CarrierProvider` interface with deterministic mock implementations (`FedExMock`, `UPSMock`, `DHLMock`). Real carrier aggregators or direct carrier APIs can replace individual providers later without altering shipment workflows or UI code.
- **Immutable Shipment Snapshots:** Shipments capture origin and recipient address snapshots at creation/booking time so edits to warehouses or address book entries never alter historical shipments or re-printed labels.

### 1.3 Success Criteria
1. Operators and Admins can create drafts, compare carrier rates, book shipments, and download valid PDF shipping labels end-to-end.
2. All authorized roles can search, filter, sort, paginate, and CSV-export shipment listings, and inspect full tracking + audit timelines.
3. Role-based access control (RBAC) is strictly enforced on every API endpoint and reflected in the UI.
4. Invalid shipment state transitions (e.g., voiding after pickup, editing a booked shipment) are rejected cleanly with `409 Conflict`.

---

## 2. User Roles & Permissions Matrix

The system defines three internal roles:

| Capability | `admin` | `operator` | `viewer` |
| :--- | :---: | :---: | :---: |
| Sign in & view own profile | Yes | Yes | Yes |
| List, search, filter, sort, and export CSV of shipments | Yes | Yes | Yes |
| View shipment details, tracking timeline & audit log | Yes | Yes | Yes |
| Download PDF shipping labels (non-draft shipments) | Yes | Yes | Yes |
| Request carrier rate quotes (`POST /shipments/rates`) | Yes | Yes | No |
| Create/edit `draft` shipments, book shipments, clone, void | Yes | Yes | No |
| Trigger simulated tracking progression (`advance-tracking`) | Yes | Yes | No |
| Search & create saved recipient addresses | Yes | Yes | No |
| View warehouses, parcel presets, and carrier configs | Yes | Yes | Yes |
| Create/edit/deactivate warehouses, parcel presets & carrier configs | Yes | No | No |
| Create/edit/deactivate internal users & assign roles | Yes | No | No |

---

## 3. System Architecture (Modular Monolith)

### 3.1 Tech Stack
- **Backend (`backend/`):** Python 3.11+, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2, PostgreSQL, `reportlab` (PDF label generation), `PyJWT` + `bcrypt`/`passlib` (authentication), `pytest` + `httpx` (tests).
- **Frontend (`frontend/`):** React 18+ (JavaScript, Vite), Tailwind CSS, React Router, `vitest` + React Testing Library (tests).

### 3.2 Backend Module Structure (`backend/app/`)
Each domain module owns its ORM models, Pydantic schemas, service layer, and FastAPI router:
- `core/` — Environment configuration, PostgreSQL engine/session dependency, JWT signing/verification, password hashing, RBAC FastAPI dependencies (`require_roles(...)`), unified error handlers.
- `auth/` — Login endpoint, current-user endpoint, and Admin user management CRUD.
- `warehouses/` — Origin warehouses, saved recipient address book, and reusable parcel presets.
- `carriers/` — `CarrierProvider` abstract interface and mock implementations (`FedExMock`, `UPSMock`, `DHLMock`), plus `carrier_configs` management.
- `shipments/` — Shipment CRUD, rate shopping orchestration, state-machine validation, tracking simulator, server-side search/filter/pagination, CSV export, and `shipment_events` audit/tracking logging.
- `labels/` — Stateless PDF label renderer using `reportlab` from immutable shipment fields (shipment number, tracking barcode/code, origin block, recipient block, parcel weight/dimensions, carrier & service badge).

### 3.3 Carrier Provider Interface (`carriers/base.py`)
Every carrier adapter implements:
- `quote_rates(origin, recipient, parcel, multiplier) -> list[RateQuote]`: Returns deterministic service tiers (e.g., Ground/Standard, Express, Overnight) with cost (`Decimal`), currency (`USD`), and estimated transit days.
- `book_shipment(origin, recipient, parcel, service_level) -> BookingResult`: Returns carrier-specific tracking number (e.g., `FDX-...`, `1Z...`, `DHL-...`) and estimated delivery timestamp.
- `void_shipment(tracking_number) -> bool`: Validates cancellation with the carrier adapter.
- `next_tracking_event(current_status, tracking_number, force_exception=False) -> TrackingStep`: Computes the next simulated scan event, hub location, and description.

---

## 4. PostgreSQL Data Model

### 4.1 Tables

1. **`users`**
   - `id` (UUID, PK)
   - `email` (VARCHAR(255), UNIQUE, NOT NULL)
   - `full_name` (VARCHAR(120), NOT NULL)
   - `password_hash` (VARCHAR(255), NOT NULL)
   - `role` (VARCHAR(20), NOT NULL — `admin` | `operator` | `viewer`)
   - `is_active` (BOOLEAN, NOT NULL, DEFAULT `true`)
   - `created_at` (TIMESTAMPTZ, NOT NULL)
   - `updated_at` (TIMESTAMPTZ, NOT NULL)

2. **`warehouses`**
   - `id` (UUID, PK)
   - `code` (VARCHAR(32), UNIQUE, NOT NULL)
   - `name` (VARCHAR(120), NOT NULL)
   - `contact_name` (VARCHAR(120), NOT NULL)
   - `phone` (VARCHAR(40), NOT NULL)
   - `address_line1` (VARCHAR(255), NOT NULL)
   - `address_line2` (VARCHAR(255), NULLABLE)
   - `city` (VARCHAR(100), NOT NULL)
   - `state` (VARCHAR(100), NOT NULL)
   - `postal_code` (VARCHAR(30), NOT NULL)
   - `country` (VARCHAR(2), NOT NULL — ISO 3166-1 alpha-2)
   - `is_default` (BOOLEAN, NOT NULL, DEFAULT `false`)
   - `is_active` (BOOLEAN, NOT NULL, DEFAULT `true`)
   - `created_at` (TIMESTAMPTZ, NOT NULL)

3. **`recipient_addresses`**
   - `id` (UUID, PK)
   - `label` (VARCHAR(120), NULLABLE — e.g. company or nickname)
   - `contact_name` (VARCHAR(120), NOT NULL)
   - `phone` (VARCHAR(40), NOT NULL)
   - `email` (VARCHAR(255), NULLABLE)
   - `address_line1` (VARCHAR(255), NOT NULL)
   - `address_line2` (VARCHAR(255), NULLABLE)
   - `city` (VARCHAR(100), NOT NULL)
   - `state` (VARCHAR(100), NOT NULL)
   - `postal_code` (VARCHAR(30), NOT NULL)
   - `country` (VARCHAR(2), NOT NULL)
   - `created_at` (TIMESTAMPTZ, NOT NULL)

4. **`parcel_presets`**
   - `id` (UUID, PK)
   - `name` (VARCHAR(100), UNIQUE, NOT NULL)
   - `length_cm` (NUMERIC(8,2), NOT NULL)
   - `width_cm` (NUMERIC(8,2), NOT NULL)
   - `height_cm` (NUMERIC(8,2), NOT NULL)
   - `default_weight_kg` (NUMERIC(8,2), NOT NULL)
   - `is_active` (BOOLEAN, NOT NULL, DEFAULT `true`)

5. **`carrier_configs`**
   - `id` (UUID, PK)
   - `code` (VARCHAR(32), UNIQUE, NOT NULL — `fedex` | `ups` | `dhl`)
   - `display_name` (VARCHAR(64), NOT NULL)
   - `is_enabled` (BOOLEAN, NOT NULL, DEFAULT `true`)
   - `rate_multiplier` (NUMERIC(5,2), NOT NULL, DEFAULT `1.00`)
   - `updated_at` (TIMESTAMPTZ, NOT NULL)

6. **`shipments`**
   - `id` (UUID, PK)
   - `shipment_number` (VARCHAR(32), UNIQUE, NOT NULL — e.g. `SHP-20261204-A1B2C3`)
   - `order_reference` (VARCHAR(80), NULLABLE, INDEXED)
   - `status` (VARCHAR(32), NOT NULL, INDEXED)
   - `origin_warehouse_id` (UUID, FK -> `warehouses.id`, NOT NULL, INDEXED)
   - `origin_snapshot` (JSONB, NOT NULL)
   - `recipient_snapshot` (JSONB, NOT NULL)
   - `weight_kg` (NUMERIC(8,2), NOT NULL)
   - `length_cm` (NUMERIC(8,2), NOT NULL)
   - `width_cm` (NUMERIC(8,2), NOT NULL)
   - `height_cm` (NUMERIC(8,2), NOT NULL)
   - `carrier_code` (VARCHAR(32), NULLABLE, INDEXED)
   - `service_level` (VARCHAR(64), NULLABLE)
   - `rate_amount` (NUMERIC(10,2), NULLABLE)
   - `currency` (VARCHAR(3), NOT NULL, DEFAULT `'USD'`)
   - `tracking_number` (VARCHAR(64), UNIQUE, NULLABLE, INDEXED)
   - `estimated_delivery_at` (TIMESTAMPTZ, NULLABLE)
   - `created_by` (UUID, FK -> `users.id`, NOT NULL)
   - `booked_at` (TIMESTAMPTZ, NULLABLE)
   - `voided_at` (TIMESTAMPTZ, NULLABLE)
   - `created_at` (TIMESTAMPTZ, NOT NULL, INDEXED)
   - `updated_at` (TIMESTAMPTZ, NOT NULL)

7. **`shipment_events`**
   - `id` (UUID, PK)
   - `shipment_id` (UUID, FK -> `shipments.id` ON DELETE CASCADE, NOT NULL, INDEXED)
   - `category` (VARCHAR(20), NOT NULL — `audit` | `tracking`)
   - `status` (VARCHAR(32), NOT NULL)
   - `location` (VARCHAR(120), NULLABLE)
   - `description` (TEXT, NOT NULL)
   - `actor_user_id` (UUID, FK -> `users.id`, NULLABLE)
   - `occurred_at` (TIMESTAMPTZ, NOT NULL, INDEXED)

---

## 5. Shipment Lifecycle & State Machine

Valid statuses: `draft`, `label_created`, `picked_up`, `in_transit`, `out_for_delivery`, `exception`, `delivered`, `cancelled`.

Allowed transitions:
- `draft` -> `label_created` (via book) | `cancelled` (via void)
- `label_created` -> `picked_up` (via advance tracking) | `cancelled` (via void; allowed only before pickup)
- `picked_up` -> `in_transit`
- `in_transit` -> `out_for_delivery` | `exception`
- `out_for_delivery` -> `delivered` | `exception`
- `exception` -> `in_transit` | `delivered`
- Terminal states (`delivered`, `cancelled`): no further transitions permitted.

Any disallowed transition returns HTTP `409 Conflict` with code `INVALID_STATE_TRANSITION`.

---

## 6. REST API Contract (`/api/v1`)

### 6.1 Error Format
All errors return a uniform JSON envelope:
```json
{
  "error": {
    "code": "INVALID_STATE_TRANSITION",
    "message": "Cannot void a shipment once it has been picked up.",
    "details": null
  }
}
```
- `401 Unauthorized` — Missing, expired, or invalid JWT token, or inactive user.
- `403 Forbidden` — Authenticated user lacks required role.
- `404 Not Found` — Entity ID does not exist.
- `409 Conflict` — Illegal state transition, duplicate unique key (e.g., email/warehouse code), or disabled carrier.
- `422 Unprocessable Entity` — Request payload validation failure (e.g., non-positive weight/dimensions).

### 6.2 Endpoints
- **Auth & Users**
  - `POST /api/v1/auth/login` — Validates credentials, returns `{ access_token, token_type, user }`.
  - `GET /api/v1/auth/me` — Returns authenticated user.
  - `GET /api/v1/users` *(admin)* — List users.
  - `POST /api/v1/users` *(admin)* — Create user.
  - `PATCH /api/v1/users/{id}` *(admin)* — Update `full_name`, `role`, or `is_active`.
- **Reference Data**
  - `GET /api/v1/warehouses` *(all roles)* — List warehouses (`active_only` optional query param).
  - `POST /api/v1/warehouses` *(admin)* — Create warehouse (automatically clears previous `is_default` if set true).
  - `PATCH /api/v1/warehouses/{id}` *(admin)* — Update warehouse or toggle `is_default`/`is_active`.
  - `GET /api/v1/parcel-presets` *(all roles)* — List parcel presets.
  - `POST /api/v1/parcel-presets` *(admin)* — Create preset.
  - `PATCH /api/v1/parcel-presets/{id}` *(admin)* — Update preset.
  - `GET /api/v1/recipient-addresses` *(all roles)* — Search saved recipient addresses (`q` query param).
  - `POST /api/v1/recipient-addresses` *(admin, operator)* — Save recipient address.
  - `GET /api/v1/carriers` *(all roles)* — List carrier configurations.
  - `PATCH /api/v1/carriers/{code}` *(admin)* — Toggle `is_enabled` or update `rate_multiplier`.
- **Shipments & Labels**
  - `POST /api/v1/shipments/rates` *(admin, operator)* — Input: `origin_warehouse_id`, `recipient` (postal_code, country, city, state), `parcel` (`weight_kg`, `length_cm`, `width_cm`, `height_cm`). Returns sorted quotes across enabled carriers.
  - `GET /api/v1/shipments` *(all roles)* — Query params: `page` (default 1), `page_size` (default 20, max 100), `q` (matches `shipment_number`, `tracking_number`, `order_reference`, or recipient name/city), `status`, `carrier_code`, `warehouse_id`, `date_from`, `date_to`, `sort_by` (`created_at` | `rate_amount` | `status`), `sort_dir` (`asc` | `desc`). Returns `{ items, total, page, page_size, counts_by_status }`.
  - `GET /api/v1/shipments/export` *(all roles)* — Accepts same filter params as `GET /api/v1/shipments` and streams `text/csv`.
  - `POST /api/v1/shipments` *(admin, operator)* — Creates `draft` (or books immediately into `label_created` if `book_now: true` with `carrier_code` & `service_level`). Optional `save_recipient: true` persists into `recipient_addresses`.
  - `GET /api/v1/shipments/{id}` *(all roles)* — Returns shipment + ordered `events` array.
  - `PATCH /api/v1/shipments/{id}` *(admin, operator)* — Updates `draft` shipment fields (`409` if not `draft`).
  - `POST /api/v1/shipments/{id}/book` *(admin, operator)* — Books `draft` with `{ carrier_code, service_level }` (`409` if not `draft` or carrier disabled).
  - `POST /api/v1/shipments/{id}/void` *(admin, operator)* — Transitions `draft` or `label_created` to `cancelled` (`409` otherwise).
  - `POST /api/v1/shipments/{id}/clone` *(admin, operator)* — Creates a new `draft` copying origin warehouse, recipient snapshot, and parcel dimensions/weight.
  - `POST /api/v1/shipments/{id}/advance-tracking` *(admin, operator)* — Optional `{ force_exception: boolean }`; appends next simulated `tracking` event and updates shipment status.
  - `GET /api/v1/shipments/{id}/label.pdf` *(all roles)* — Streams `application/pdf` shipping label (`409` if shipment is `draft` or `cancelled`).

---

## 7. Frontend Architecture & UI Flows (`frontend/src/`)

### 7.1 Structure
- `api/client.js` — Fetch wrapper injecting `Authorization: Bearer <token>`, handling `401` logout/redirect, and normalizing `{ error }` payloads.
- `auth/AuthContext.jsx` & `auth/RoleGuard.jsx` — Stores user session and gates routes/buttons by role.
- `components/` — `AppShell`, `StatusBadge`, `CarrierBadge`, `Pagination`, `ConfirmDialog`, `ToastProvider`, `AddressForm`.
- `pages/`:
  - `LoginPage.jsx` (`/login`) — Email/password login form.
  - `ShipmentListPage.jsx` (`/shipments`) — Default landing view:
    - Status summary tabs (`All`, `Draft`, `Label Created`, `Picked Up`, `In Transit`, `Out for Delivery`, `Exception`, `Delivered`, `Cancelled`) with counts.
    - URL-synced search & filter bar (query, carrier, warehouse, date range).
    - Header actions: **Export CSV** (all roles) and **+ New Shipment** (`admin`, `operator`).
    - Paginated table with row actions: **View**, **Download Label** (when booked), **Clone** (`admin`, `operator`).
  - `ShipmentCreatePage.jsx` (`/shipments/new` and `/shipments/:id/edit`) — 2-column creation/draft workspace:
    - Left column: Origin Warehouse selector, Recipient Address fields + Address Book search picker + "Save recipient for reuse" checkbox, Parcel Preset selector + custom `L × W × H (cm)` and `weight (kg)` + `order_reference`.
    - Right column: Sticky **Rate Shopping** panel ("Get Rates" button displays sorted FedEx/UPS/DHL cards with price and ETA), **Save as Draft**, and **Book & Generate Label** primary action.
  - `ShipmentDetailPage.jsx` (`/shipments/:id`) — Header with status badge, tracking number, and role-gated action bar (**Edit Draft**, **Book**, **Download PDF Label**, **Clone**, **Void**, **Advance Tracking** + exception trigger for sandbox testing); body with Origin, Recipient, Parcel/Cost cards, and chronological **Tracking & Audit Timeline**.
  - `SettingsPage.jsx` (`/settings`) — Tabbed management view: **Warehouses**, **Parcel Presets**, **Carriers** (read-only for `operator`/`viewer`, editable for `admin`), and **Users & Roles** (`admin` only).

---

## 8. Verification & Testing Strategy

### 8.1 Backend (`pytest`)
- **RBAC Suite:** Verify every endpoint enforces `admin`, `operator`, and `viewer` permissions (`401` unauthenticated, `403` unauthorized role).
- **State Machine & Error Suite:** Verify all legal transitions and assert `409 Conflict` for illegal transitions (editing non-draft, voiding after pickup, booking with disabled carrier, downloading label for draft/cancelled).
- **Carrier & Label Suite:** Verify deterministic rate ordering/multipliers across `FedExMock`, `UPSMock`, `DHLMock`, and verify `GET /label.pdf` returns `200`, `application/pdf`, and valid `%PDF` header bytes.
- **Listing & Export Suite:** Verify search `q`, status/carrier/warehouse/date filters, `counts_by_status`, pagination boundaries, and CSV export headers/rows.

### 8.2 Frontend (`vitest` + React Testing Library)
- Verify role-based rendering (`viewer` does not see "+ New Shipment", "Book", "Void", or "Users" tab).
- Verify `ShipmentListPage` filter/tab state updates API query parameters.
- Verify `ShipmentCreatePage` form validation, preset auto-fill, rate quote selection, and draft/book actions.

---

## 9. Deferred (Post-v1)
- Bulk CSV shipment import & batch label printing
- Live external carrier API credentials & webhook ingestion
- Automated email/SMS customer tracking notifications
- Multi-piece shipments, customs declarations, and billing/invoicing
