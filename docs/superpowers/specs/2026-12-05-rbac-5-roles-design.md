# Sub-Project A: 5-Role Permission RBAC — Design Specification

**Date:** 2026-12-05  
**Status:** Draft for User Review  
**Branch:** `feat/shipment-portal`  
**Parent Spec:** `docs/superpowers/specs/2026-12-04-shipment-portal-design.md`

---

## 1. Purpose & Scope
Replace the 3-role (`admin`, `operator`, `viewer`) model with a database-backed **5-role permission system** (`ADMIN`, `MANAGER`, `DISPATCHER`, `DRIVER`, `VIEWER`), expose `/api/v1/roles`, enforce permission strings on backend APIs via `require_permissions(...)`, and enforce permission-based UI/route guards (`RequireAuth`, `hasPermission`) across the React frontend.

This is **Sub-project A** in the A → B → C roadmap (A: 5-Role RBAC → B: Dashboard `/`, Shipment Creation Enhancements, Status/Delete & `/tracking` → C: Document Management `shipment_documents`).

---

## 2. Roles & Permission Matrix

| Role Code | Name | Permissions |
| :--- | :--- | :--- |
| `ADMIN` | Administrator | `["*"]` |
| `MANAGER` | Operations Manager | `["shipments:read", "shipments:write", "shipments:delete", "documents:write", "users:read", "roles:read"]` |
| `DISPATCHER` | Dispatcher | `["shipments:read", "shipments:write", "documents:write"]` |
| `DRIVER` | Driver | `["shipments:read", "shipments:status"]` |
| `VIEWER` | Viewer | `["shipments:read"]` |

---

## 3. Data Model & Migration (`0002_roles_and_permissions.py`)

### 3.1 `roles` Table
- `id` (`Uuid(as_uuid=True)`, PK)
- `code` (`VARCHAR(32)`, UNIQUE, NOT NULL — `ADMIN`, `MANAGER`, `DISPATCHER`, `DRIVER`, `VIEWER`)
- `name` (`VARCHAR(80)`, NOT NULL)
- `permissions` (`JSON().with_variant(JSONB(), "postgresql")`, NOT NULL)
- `created_at` (`TIMESTAMPTZ`, NOT NULL)

### 3.2 `users` Table Updates
- `users.role` stores uppercase role code (`ADMIN`, `MANAGER`, `DISPATCHER`, `DRIVER`, `VIEWER`) referencing `roles.code` (`ForeignKey("roles.code")`).
- Migration `0002_roles_and_permissions.py`:
  1. Creates `roles` table and seeds the 5 canonical roles.
  2. Maps any existing `users.role` rows (`admin` → `ADMIN`, `operator` → `DISPATCHER`, `viewer` → `VIEWER`) before adding the FK constraint to `roles.code`.

### 3.3 Startup & CLI Seeding (`app/seed.py` & `app/main.py` lifespan)
- `seed_defaults(db)` idempotently upserts/creates the 5 roles and 5 default accounts:
  - `admin@shipmentportal.local` / `Admin@123` (`ADMIN`)
  - `manager@shipmentportal.local` / `Manager@123` (`MANAGER`)
  - `dispatcher@shipmentportal.local` / `Dispatcher@123` (`DISPATCHER`)
  - `driver@shipmentportal.local` / `Driver@123` (`DRIVER`)
  - `viewer@shipmentportal.local` / `Viewer@123` (`VIEWER`)
- FastAPI lifespan runs `seed_defaults` on startup when tables exist (catching/skipping safely if migrations have not been applied yet, and keeping test fixtures isolated).

---

## 4. Backend RBAC & `/api/v1/roles`

### 4.1 Permission Dependencies (`backend/app/core/deps.py`)
- `get_current_user` eager-loads `User.role_obj` (or fetches `Role.permissions`) so `current_user.permissions` is always available.
- `require_permissions(*required: str, any_of: tuple[str, ...] = ())`:
  - Grants access if `"*"` is in `user.permissions`.
  - Grants access if all `required` permissions are present AND (if `any_of` is non-empty) at least one permission in `any_of` is present.
  - Otherwise raises `AppError(403, "FORBIDDEN", "Insufficient permissions")`.

### 4.2 Endpoint Permission Mapping
- `GET /api/v1/roles`: `roles:read` (`ADMIN`, `MANAGER`) — returns `list[RoleOut]` (`id`, `code`, `name`, `permissions`, `created_at`).
- `GET /api/v1/users`: `users:read` (`ADMIN`, `MANAGER`).
- `POST /api/v1/users`, `PATCH /api/v1/users/{id}`: `*` (`ADMIN` only). Validates `role` exists in `roles` (`422` if invalid).
- `POST /api/v1/warehouses`, `PATCH /api/v1/warehouses/{id}`, `POST /api/v1/parcel-presets`, `PATCH /api/v1/parcel-presets/{id}`, `PATCH /api/v1/carriers/{code}`: `*` (`ADMIN` only).
- `GET /api/v1/warehouses`, `parcel-presets`, `recipient-addresses`, `carriers`: any authenticated user.
- `POST /api/v1/recipient-addresses`: `shipments:write` (`ADMIN`, `MANAGER`, `DISPATCHER`).
- `GET /api/v1/shipments`, `GET /api/v1/shipments/export`, `GET /api/v1/shipments/{id}`, `GET /api/v1/shipments/{id}/label.pdf`: `shipments:read` (all 5 roles).
- `POST /api/v1/shipments/rates`, `POST /api/v1/shipments`, `PATCH /api/v1/shipments/{id}`, `POST /api/v1/shipments/{id}/book`, `POST /api/v1/shipments/{id}/void`, `POST /api/v1/shipments/{id}/clone`: `shipments:write` (`ADMIN`, `MANAGER`, `DISPATCHER`).
- `POST /api/v1/shipments/{id}/advance-tracking`: `any_of=("shipments:status", "shipments:write")` (`ADMIN`, `MANAGER`, `DISPATCHER`, `DRIVER`).

### 4.3 Auth Response Shape
- `UserOut` (returned in `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `GET/POST/PATCH /api/v1/users`) includes `role: str` (`ADMIN`..`VIEWER`) and `permissions: list[str]`.

---

## 5. Frontend `RequireAuth` & Permission Guards
- `AuthContext.jsx` exposes `hasPermission(perm)` and `hasAnyPermission(perms)` checking `user?.permissions` (`"*"` matches everything).
- `RoleGuard.jsx` exports `RequireAuth` (alias/enhanced `ProtectedRoute` + permission/role guard) and `RoleGuard` supporting `permission` / `anyPermission` props alongside `roles`:
  - `/shipments/new` and `/shipments/:id/edit` require `shipments:write`.
  - `AppShell.jsx`: `+ New Shipment` link gated by `shipments:write`.
  - `ShipmentListPage.jsx`: `+ New Shipment` and `Clone` gated by `shipments:write`.
  - `ShipmentDetailPage.jsx`: `Edit Draft`, `Clone`, `Void Shipment` gated by `shipments:write`; `Advance Tracking` & `Simulate Exception` gated by `anyPermission={["shipments:status", "shipments:write"]}` (so `DRIVER` can advance tracking but cannot edit/clone/void).
  - `SettingsPage.jsx`: `Users & Roles` tab visible when `hasAnyPermission(["users:read", "roles:read"])`; displays **Roles & Permissions** matrix table (`GET /api/v1/roles`) + Users list (`GET /api/v1/users`), while Create/Edit User controls are gated to `hasPermission("*")` (`ADMIN` only).

---

## 6. Verification Scope
- Backend `pytest`: update existing auth/reference/shipments tests to the 5 roles (`ADMIN`, `MANAGER`, `DISPATCHER`, `DRIVER`, `VIEWER`), test `GET /api/v1/roles`, verify `MANAGER` can read users/roles (`200`) but cannot mutate users (`403`), verify `DRIVER` can call `advance-tracking` (`200`) but receives `403` on create/book/void/clone/rates.
- Frontend `vitest`: update existing tests for uppercase role codes + `permissions` arrays, test `MANAGER` read-only Users & Roles tab, `DRIVER` tracking-only controls, and `VIEWER` read-only state.
