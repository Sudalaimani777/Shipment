# Multi-Carrier Shipment Creation & Listing Portal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the single-company Multi-Carrier Shipment Creation & Listing Portal (`backend/` in Python FastAPI + PostgreSQL, `frontend/` in React JS + Tailwind CSS), starting with `backend/` and `frontend/` setup on branch `Project` and implementing features on branches created from `Project`.

**Architecture:** Modular monolith backend (`backend/app/`) with isolated domain packages (`core`, `auth`, `warehouses`, `carriers`, `shipments`, `labels`), PostgreSQL persistence via SQLAlchemy 2.0 + Alembic, deterministic mock `CarrierProvider` adapters (`FedExMock`, `UPSMock`, `DHLMock`), and on-demand `reportlab` PDF label streaming. React (JS, Vite) + Tailwind CSS frontend (`frontend/src/`) communicating over `/api/v1` with JWT auth and role guards (`admin`, `operator`, `viewer`).

**Tech Stack:** Python 3.12 (`py -3.12`), FastAPI, SQLAlchemy 2.0, Alembic, PostgreSQL 18 (`psycopg[binary]`), Pydantic v2, `PyJWT`, `bcrypt`, `reportlab`, `pytest`, `httpx`, Node 26 / npm 11, React 18+ (JS, Vite), Tailwind CSS, React Router, `vitest`, `@testing-library/react`.

**Spec:** `docs/superpowers/specs/2026-12-04-shipment-portal-design.md`

## Global Constraints

- Base setup (Tasks 1 and 2: `backend/` and `frontend/` installation and scaffolding) MUST be committed on branch `Project` first; feature work proceeds on branch(es) created from `Project`.
- Backend uses Python 3.12 (`py -3.12 -m venv backend\.venv`), FastAPI, SQLAlchemy 2.0, Alembic, PostgreSQL, and `reportlab`.
- Frontend uses React with JavaScript (`.js`/`.jsx`, no TypeScript) and Tailwind CSS.
- Exactly three roles: `admin`, `operator`, `viewer` (no multi-tenancy, no Platform Super Admin).
- Uniform error envelope on all API errors: `{"error": {"code": "<CODE>", "message": "<MSG>", "details": <any|null>}}`.
- Valid shipment statuses: `draft`, `label_created`, `picked_up`, `in_transit`, `out_for_delivery`, `exception`, `delivered`, `cancelled`.
- Immutable `origin_snapshot` and `recipient_snapshot` JSONB columns on `shipments` so reference edits never mutate historical shipments or labels.
- `.venv/`, `node_modules/`, `__pycache__/`, `.env`, and `dist/` must be excluded via `.gitignore`.

## Review Focus

- **Voiding after pickup:** Attempting `POST /api/v1/shipments/{id}/void` when status is `picked_up` or later must return `409 Conflict` (`INVALID_STATE_TRANSITION`) and leave the shipment status unchanged.
- **Label download on unbooked/cancelled shipment:** Requesting `GET /api/v1/shipments/{id}/label.pdf` when status is `draft` or `cancelled` must return `409 Conflict` instead of generating an invalid PDF.
- **Disabled carrier booking/quoting:** If `carrier_configs.is_enabled` is `false` for a carrier, `POST /api/v1/shipments/rates` must omit it and `POST /api/v1/shipments/{id}/book` must reject it with `409 Conflict` (`CARRIER_DISABLED`).
- **Historical snapshot immutability:** Updating a `warehouse` address after a shipment is booked must not change `origin_snapshot` on the existing shipment or the address printed on its `/label.pdf`.
- **Viewer mutation guard:** A `viewer` token calling any write endpoint (`POST /shipments`, `POST /shipments/rates`, `POST /recipient-addresses`, `PATCH /carriers/*`, `POST /users`) must receive `403 Forbidden`, and the UI must hide mutation controls for `viewer`.

---

## File Structure Map

- Root: `.gitignore`, `docs/superpowers/specs/2026-12-04-shipment-portal-design.md`, `docs/superpowers/plans/2026-12-04-shipment-portal.md`
- Backend (`backend/`):
  - `requirements.txt`, `.env.example`, `alembic.ini`, `alembic/env.py`, `alembic/versions/`
  - `app/main.py` — FastAPI app factory, CORS, router mounting, exception handlers
  - `app/core/config.py` — `Settings` loaded from env
  - `app/core/database.py` — SQLAlchemy `Base`, `engine`, `SessionLocal`, `get_db`
  - `app/core/errors.py` — `AppError` and uniform JSON exception handlers
  - `app/core/security.py` — `hash_password`, `verify_password`, `create_access_token`, `decode_access_token`
  - `app/core/deps.py` — `get_current_user`, `require_roles`
  - `app/auth/models.py`, `schemas.py`, `service.py`, `router.py`
  - `app/warehouses/models.py`, `schemas.py`, `service.py`, `router.py`
  - `app/carriers/base.py`, `models.py`, `schemas.py`, `mocks.py`, `service.py`, `router.py`
  - `app/labels/pdf.py`
  - `app/shipments/models.py`, `schemas.py`, `state_machine.py`, `service.py`, `router.py`
  - `app/seed.py` — Idempotent default admin, warehouse, parcel presets, and carrier configs seeder
  - `tests/conftest.py`, `test_health.py`, `test_auth_rbac.py`, `test_reference_data.py`, `test_carriers_labels.py`, `test_shipments.py`
- Frontend (`frontend/`):
  - `package.json`, `vite.config.js`, `index.html`, `src/index.css`, `src/main.jsx`, `src/App.jsx`
  - `src/api/client.js`
  - `src/auth/AuthContext.jsx`, `src/auth/RoleGuard.jsx`
  - `src/components/AppShell.jsx`, `StatusBadge.jsx`, `CarrierBadge.jsx`, `Pagination.jsx`, `ConfirmDialog.jsx`, `ToastProvider.jsx`, `AddressForm.jsx`
  - `src/pages/LoginPage.jsx`, `ShipmentListPage.jsx`, `ShipmentCreatePage.jsx`, `ShipmentDetailPage.jsx`, `SettingsPage.jsx`
  - `tests/setup.js`, `App.test.jsx`, `AuthSettings.test.jsx`, `ShipmentList.test.jsx`, `ShipmentCreateDetail.test.jsx`

---

### Task 1: Backend Setup & Health Endpoint (on branch `Project`)

**Files:**
- Create: `.gitignore`
- Create: `backend/requirements.txt`
- Create: `backend/.env.example`
- Create: `backend/app/__init__.py`
- Create: `backend/app/core/__init__.py`
- Create: `backend/app/core/config.py`
- Create: `backend/app/core/errors.py`
- Create: `backend/app/main.py`
- Test: `backend/tests/__init__.py`
- Test: `backend/tests/test_health.py`

**Interfaces:**
- Produces:
  - `app.core.config.Settings` and `get_settings() -> Settings`
  - `app.core.errors.AppError(status_code: int, code: str, message: str, details: Any = None)`
  - `app.main.create_app() -> FastAPI` and `app: FastAPI` exposing `GET /api/v1/health`

- [ ] **Step 1: Create root `.gitignore`, `backend/requirements.txt`, and `backend/.env.example`**

`.gitignore`:
```gitignore
# Python
backend/.venv/
**/__pycache__/
*.py[cod]
.pytest_cache/
backend/.env

# Node / Frontend
frontend/node_modules/
frontend/dist/
frontend/.env

# OS / Editors
.DS_Store
Thumbs.db
```

`backend/requirements.txt`:
```text
fastapi==0.115.6
uvicorn[standard]==0.32.1
sqlalchemy==2.0.36
alembic==1.14.0
psycopg[binary]==3.2.3
pydantic==2.10.3
pydantic-settings==2.6.1
PyJWT==2.10.1
bcrypt==4.2.1
reportlab==4.2.5
python-multipart==0.0.19
pytest==8.3.4
httpx==0.28.1
```

`backend/.env.example`:
```env
DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5432/shipment_portal
TEST_DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5432/shipment_portal_test
JWT_SECRET=change-me-in-production-at-least-32-chars
JWT_EXPIRE_MINUTES=480
CORS_ORIGINS=http://localhost:5173
```

- [ ] **Step 2: Create Python 3.12 virtualenv and install backend dependencies**

Run in `backend/`:
```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```
Expected: All packages install cleanly with exit code 0.

- [ ] **Step 3: Write the failing health & error-envelope test**

`backend/tests/test_health.py`:
```python
from fastapi.testclient import TestClient
from app.main import create_app


def test_health_endpoint_returns_ok():
    app = create_app()
    client = TestClient(app)
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_not_found_uses_uniform_error_envelope():
    app = create_app()
    client = TestClient(app)
    res = client.get("/api/v1/nonexistent-route")
    assert res.status_code == 404
    body = res.json()
    assert "error" in body
    assert body["error"]["code"] == "NOT_FOUND"
```

- [ ] **Step 4: Run test to verify it fails**

Run in `backend/`:
```powershell
.\.venv\Scripts\python.exe -m pytest tests/test_health.py -v
```
Expected: FAIL (`ModuleNotFoundError: No module named 'app'`).

- [ ] **Step 5: Implement `config.py`, `errors.py`, and `main.py`**

`backend/app/core/config.py`:
```python
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/shipment_portal"
    test_database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/shipment_portal_test"
    jwt_secret: str = "dev-secret-key-change-before-production-32bytes"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 480
    cors_origins: str = "http://localhost:5173"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


@lru_cache
def get_settings() -> Settings:
    return Settings()
```

`backend/app/core/errors.py`:
```python
from typing import Any
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class AppError(Exception):
    def __init__(self, status_code: int, code: str, message: str, details: Any = None):
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details
        super().__init__(message)


def error_response(status_code: int, code: str, message: str, details: Any = None) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": {"code": code, "message": message, "details": details}},
    )


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(_: Request, exc: AppError) -> JSONResponse:
        return error_response(exc.status_code, exc.code, exc.message, exc.details)

    @app.exception_handler(HTTPException)
    async def handle_http_error(_: Request, exc: HTTPException) -> JSONResponse:
        code = "NOT_FOUND" if exc.status_code == 404 else "HTTP_ERROR"
        if exc.status_code == 401:
            code = "UNAUTHORIZED"
        elif exc.status_code == 403:
            code = "FORBIDDEN"
        return error_response(exc.status_code, code, str(exc.detail))

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        return error_response(422, "VALIDATION_ERROR", "Request validation failed", exc.errors())
```

`backend/app/main.py`:
```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.exceptions import HTTPException as StarletteHTTPException
from app.core.config import get_settings
from app.core.errors import error_response, register_exception_handlers


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Shipment Portal API", version="0.1.0")

    origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)

    @app.exception_handler(StarletteHTTPException)
    async def handle_starlette_http(_request, exc: StarletteHTTPException):
        code = "NOT_FOUND" if exc.status_code == 404 else "HTTP_ERROR"
        return error_response(exc.status_code, code, str(exc.detail))

    @app.get("/api/v1/health")
    def health():
        return {"status": "ok"}

    return app


app = create_app()
```

- [ ] **Step 6: Run test to verify it passes and commit on `Project`**

Run in `backend/`:
```powershell
.\.venv\Scripts\python.exe -m pytest tests/test_health.py -v
```
Expected: 2 passed.

Commit from repo root:
```powershell
git add .gitignore backend/requirements.txt backend/.env.example backend/app backend/tests
git commit -m "chore(backend): initialize FastAPI project and virtual environment"
```

---

### Task 2: Frontend Setup (React JS + Vite + Tailwind CSS) (on branch `Project`)

**Files:**
- Create: `frontend/package.json`
- Create: `frontend/vite.config.js`
- Create: `frontend/index.html`
- Create: `frontend/.env.example`
- Create: `frontend/src/index.css`
- Create: `frontend/src/main.jsx`
- Create: `frontend/src/App.jsx`
- Create: `frontend/src/api/client.js`
- Test: `frontend/tests/setup.js`
- Test: `frontend/tests/App.test.jsx`

**Interfaces:**
- Produces:
  - `apiFetch(path, options)` in `frontend/src/api/client.js` returning parsed JSON (or `Blob` when `rawResponse: true`), throwing `ApiError(status, code, message, details)`.
  - `App` component in `frontend/src/App.jsx` wrapped with `BrowserRouter`.

- [ ] **Step 1: Initialize `frontend/package.json` and install dependencies**

`frontend/package.json`:
```json
{
  "name": "shipment-portal-frontend",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "test": "vitest run"
  },
  "dependencies": {
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-router-dom": "^6.28.0"
  },
  "devDependencies": {
    "@tailwindcss/vite": "^4.0.0",
    "@testing-library/jest-dom": "^6.6.3",
    "@testing-library/react": "^16.1.0",
    "@vitejs/plugin-react": "^4.3.4",
    "jsdom": "^25.0.1",
    "tailwindcss": "^4.0.0",
    "vite": "^6.0.5",
    "vitest": "^2.1.8"
  }
}
```

Run in `frontend/`:
```powershell
npm install
```
Expected: `node_modules` installed, `package-lock.json` generated, exit code 0.

- [ ] **Step 2: Create Vite config, HTML entry, Tailwind CSS, and test setup**

`frontend/vite.config.js`:
```javascript
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./tests/setup.js",
  },
});
```

`frontend/index.html`:
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Shipment Portal</title>
  </head>
  <body class="bg-slate-50 text-slate-900 antialiased">
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

`frontend/src/index.css`:
```css
@import "tailwindcss";
```

`frontend/.env.example`:
```env
VITE_API_BASE_URL=/api/v1
```

`frontend/tests/setup.js`:
```javascript
import "@testing-library/jest-dom/vitest";
```

- [ ] **Step 3: Write the failing frontend smoke & API client test**

`frontend/tests/App.test.jsx`:
```jsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { ApiError, apiFetch } from "../src/api/client";

describe("Frontend bootstrap", () => {
  it("renders Shipment Portal title", () => {
    render(<App />);
    expect(screen.getByText(/Shipment Portal/i)).toBeInTheDocument();
  });

  it("normalizes API error envelopes", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({
        error: { code: "INVALID_STATE_TRANSITION", message: "Cannot void", details: null },
      }),
    });

    await expect(apiFetch("/shipments/1/void", { method: "POST" })).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      code: "INVALID_STATE_TRANSITION",
      message: "Cannot void",
    });
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run in `frontend/`:
```powershell
npm test
```
Expected: FAIL (`Cannot find module '../src/App'`).

- [ ] **Step 5: Implement `api/client.js`, `App.jsx`, and `main.jsx`**

`frontend/src/api/client.js`:
```javascript
const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api/v1";

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredToken() {
  return localStorage.getItem("sp_token");
}

export function setStoredToken(token) {
  if (token) localStorage.setItem("sp_token", token);
  else localStorage.removeItem("sp_token");
}

export async function apiFetch(path, options = {}) {
  const { rawResponse = false, headers = {}, ...rest } = options;
  const token = getStoredToken();
  const mergedHeaders = {
    ...(rest.body && !(rest.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  };

  const response = await fetch(`${API_BASE}${path}`, { ...rest, headers: mergedHeaders });

  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const err = payload?.error;
    if (response.status === 401 && typeof window !== "undefined") {
      setStoredToken(null);
      window.dispatchEvent(new CustomEvent("sp:unauthorized"));
    }
    throw new ApiError(
      response.status,
      err?.code || "HTTP_ERROR",
      err?.message || `Request failed with status ${response.status}`,
      err?.details ?? null
    );
  }

  if (rawResponse) return response;
  if (response.status === 204) return null;
  return response.json();
}
```

`frontend/src/App.jsx`:
```jsx
import { BrowserRouter, Route, Routes } from "react-router-dom";

export default function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="rounded-xl bg-white p-8 shadow-sm border border-slate-200 text-center">
          <h1 className="text-2xl font-semibold text-slate-900">Shipment Portal</h1>
          <p className="mt-2 text-sm text-slate-600">Frontend initialized with React + Tailwind CSS.</p>
        </div>
      </div>
    </BrowserRouter>
  );
}
```

`frontend/src/main.jsx`:
```jsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
```

- [ ] **Step 6: Run tests + production build, commit on `Project`, then create feature branch**

Run in `frontend/`:
```powershell
npm test
npm run build
```
Expected: 2 passed, `dist/` builds cleanly.

Commit base setup on `Project`, then create working branch from `Project`:
```powershell
git add frontend/package.json frontend/package-lock.json frontend/vite.config.js frontend/index.html frontend/.env.example frontend/src frontend/tests
git commit -m "chore(frontend): initialize React JS, Vite, Tailwind CSS, and Vitest"
git checkout -b feat/shipment-portal
```

---

### Task 3: PostgreSQL Models, Database Session & Alembic Migration (on `feat/shipment-portal`)

**Files:**
- Create: `backend/app/core/database.py`
- Create: `backend/alembic.ini`
- Create: `backend/alembic/env.py`
- Create: `backend/alembic/script.py.mako`
- Create: `backend/app/auth/__init__.py`, `backend/app/auth/models.py`
- Create: `backend/app/warehouses/__init__.py`, `backend/app/warehouses/models.py`
- Create: `backend/app/carriers/__init__.py`, `backend/app/carriers/models.py`
- Create: `backend/app/shipments/__init__.py`, `backend/app/shipments/models.py`
- Create: `backend/app/seed.py`
- Test: `backend/tests/conftest.py`, `backend/tests/test_models.py`

**Interfaces:**
- Produces:
  - `Base`, `get_db()`, `get_engine()` in `app/core/database.py`
  - ORM models: `User`, `Warehouse`, `RecipientAddress`, `ParcelPreset`, `CarrierConfig`, `Shipment`, `ShipmentEvent`
  - `seed_defaults(db: Session)` in `app/seed.py`

- [ ] **Step 1: Ensure PostgreSQL databases `shipment_portal` and `shipment_portal_test` exist and configure `database.py`**

`backend/app/core/database.py`:
```python
from collections.abc import Generator
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


def get_engine(url: str | None = None):
    db_url = url or get_settings().database_url
    return create_engine(db_url, pool_pre_ping=True)


engine = get_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
```

- [ ] **Step 2: Write ORM models for all 7 tables**

`backend/app/auth/models.py`:
```python
import uuid
from datetime import datetime, timezone
from sqlalchemy import Boolean, DateTime, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="operator")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
```

`backend/app/warehouses/models.py`:
```python
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import Boolean, DateTime, Numeric, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


class Warehouse(Base):
    __tablename__ = "warehouses"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    contact_name: Mapped[str] = mapped_column(String(120), nullable=False)
    phone: Mapped[str] = mapped_column(String(40), nullable=False)
    address_line1: Mapped[str] = mapped_column(String(255), nullable=False)
    address_line2: Mapped[str | None] = mapped_column(String(255), nullable=True)
    city: Mapped[str] = mapped_column(String(100), nullable=False)
    state: Mapped[str] = mapped_column(String(100), nullable=False)
    postal_code: Mapped[str] = mapped_column(String(30), nullable=False)
    country: Mapped[str] = mapped_column(String(2), nullable=False, default="US")
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class RecipientAddress(Base):
    __tablename__ = "recipient_addresses"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    label: Mapped[str | None] = mapped_column(String(120), nullable=True)
    contact_name: Mapped[str] = mapped_column(String(120), nullable=False)
    phone: Mapped[str] = mapped_column(String(40), nullable=False)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    address_line1: Mapped[str] = mapped_column(String(255), nullable=False)
    address_line2: Mapped[str | None] = mapped_column(String(255), nullable=True)
    city: Mapped[str] = mapped_column(String(100), nullable=False)
    state: Mapped[str] = mapped_column(String(100), nullable=False)
    postal_code: Mapped[str] = mapped_column(String(30), nullable=False)
    country: Mapped[str] = mapped_column(String(2), nullable=False, default="US")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class ParcelPreset(Base):
    __tablename__ = "parcel_presets"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    length_cm: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    width_cm: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    height_cm: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    default_weight_kg: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
```

`backend/app/carriers/models.py`:
```python
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import Boolean, DateTime, Numeric, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


class CarrierConfig(Base):
    __tablename__ = "carrier_configs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(64), nullable=False)
    is_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    rate_multiplier: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("1.00"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
```

`backend/app/shipments/models.py`:
```python
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import DateTime, ForeignKey, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base


class Shipment(Base):
    __tablename__ = "shipments"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    shipment_number: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    order_reference: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="draft", index=True)
    origin_warehouse_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("warehouses.id"), nullable=False, index=True)
    origin_snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)
    recipient_snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)
    weight_kg: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    length_cm: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    width_cm: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    height_cm: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    carrier_code: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    service_level: Mapped[str | None] = mapped_column(String(64), nullable=True)
    rate_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="USD")
    tracking_number: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True, index=True)
    estimated_delivery_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    booked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc), index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    events: Mapped[list["ShipmentEvent"]] = relationship(
        back_populates="shipment",
        cascade="all, delete-orphan",
        order_by="ShipmentEvent.occurred_at.asc()",
    )


class ShipmentEvent(Base):
    __tablename__ = "shipment_events"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    shipment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    location: Mapped[str | None] = mapped_column(String(120), nullable=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc), index=True)

    shipment: Mapped[Shipment] = relationship(back_populates="events")
```

- [ ] **Step 3: Create `alembic.ini`, `alembic/env.py`, and initial migration; add `backend/tests/conftest.py` and `test_models.py`**

Write `backend/tests/conftest.py`:
```python
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from app.core.config import get_settings
from app.core.database import Base, get_db
from app.main import create_app
import app.auth.models  # noqa: F401
import app.warehouses.models  # noqa: F401
import app.carriers.models  # noqa: F401
import app.shipments.models  # noqa: F401


@pytest.fixture(scope="session")
def test_engine():
    settings = get_settings()
    engine = create_engine(settings.test_database_url, pool_pre_ping=True)
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield engine
    Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def db_session(test_engine):
    TestingSession = sessionmaker(bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    session = TestingSession()
    try:
        yield session
    finally:
        session.close()
        with test_engine.begin() as conn:
            for table in reversed(Base.metadata.sorted_tables):
                conn.execute(text(f'TRUNCATE TABLE "{table.name}" RESTART IDENTITY CASCADE'))


@pytest.fixture()
def client(db_session):
    app = create_app()
    app.dependency_overrides[get_db] = lambda: db_session
    with TestClient(app) as tc:
        yield tc
```

Write `backend/tests/test_models.py`:
```python
from decimal import Decimal
from app.carriers.models import CarrierConfig
from app.seed import seed_defaults
from app.warehouses.models import ParcelPreset, Warehouse


def test_seed_defaults_is_idempotent(db_session):
    seed_defaults(db_session)
    seed_defaults(db_session)

    assert db_session.query(CarrierConfig).count() == 3
    assert db_session.query(Warehouse).filter_by(is_default=True).count() == 1
    assert db_session.query(ParcelPreset).count() >= 3
    wh = db_session.query(Warehouse).first()
    assert wh.country == "US"
    fedex = db_session.query(CarrierConfig).filter_by(code="fedex").one()
    assert fedex.rate_multiplier == Decimal("1.00")
```

- [ ] **Step 4: Run test to verify it fails, then implement `app/seed.py` and generate Alembic migration**

Run:
```powershell
.\.venv\Scripts\python.exe -m pytest tests/test_models.py -v
```
Implement `backend/app/seed.py` (with default `admin@shipmentportal.local`, `operator@shipmentportal.local`, `viewer@shipmentportal.local`, default Warehouse `WH-MAIN`, 3 ParcelPresets, and `fedex`/`ups`/`dhl` CarrierConfigs), initialize Alembic (`alembic revision --autogenerate -m "initial schema"`), apply migration to `shipment_portal`, re-run `pytest tests/test_models.py -v` -> PASS, and commit.

---

### Task 4: Authentication, RBAC Dependencies & Admin User Management

**Files:**
- Create: `backend/app/core/security.py`
- Create: `backend/app/core/deps.py`
- Create: `backend/app/auth/schemas.py`
- Create: `backend/app/auth/service.py`
- Create: `backend/app/auth/router.py`
- Modify: `backend/app/main.py` (mount `auth.router`)
- Test: `backend/tests/test_auth_rbac.py`

**Interfaces:**
- Produces:
  - `hash_password(plain: str) -> str`, `verify_password(plain: str, hashed: str) -> bool`
  - `create_access_token(user_id: UUID, role: str) -> str`, `decode_access_token(token: str) -> dict`
  - `get_current_user(db, credentials) -> User`
  - `require_roles(*roles: str)` FastAPI dependency
  - Endpoints: `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `GET/POST /api/v1/users`, `PATCH /api/v1/users/{user_id}`

- [ ] **Step 1: Write failing tests in `backend/tests/test_auth_rbac.py`**
  - Test valid login returns JWT + user role (`admin`, `operator`, `viewer`).
  - Test inactive user login returns `401`.
  - Test `operator` and `viewer` calling `GET /api/v1/users` and `POST /api/v1/users` receive `403`.
  - Test `admin` creating a user, updating role/active status, and rejecting duplicate email with `409`.
- [ ] **Step 2: Run `pytest tests/test_auth_rbac.py -v` -> FAIL**
- [ ] **Step 3: Implement `security.py`, `deps.py`, `auth/schemas.py`, `auth/service.py`, `auth/router.py`, mount in `main.py`**
- [ ] **Step 4: Run `pytest tests/test_auth_rbac.py -v` -> PASS and commit**

---

### Task 5: Reference Data API (`warehouses`, `parcel-presets`, `recipient-addresses`, `carriers`)

**Files:**
- Create: `backend/app/warehouses/schemas.py`, `service.py`, `router.py`
- Create: `backend/app/carriers/schemas.py`, `service.py`, `router.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_reference_data.py`

**Interfaces:**
- Produces:
  - Endpoints: `GET/POST/PATCH /api/v1/warehouses`, `GET/POST/PATCH /api/v1/parcel-presets`, `GET/POST /api/v1/recipient-addresses`, `GET /api/v1/carriers`, `PATCH /api/v1/carriers/{code}`

- [ ] **Step 1: Write failing tests in `backend/tests/test_reference_data.py`**
  - Test `viewer` can `GET` warehouses, parcel presets, recipient addresses, and carriers, but receives `403` on `POST /recipient-addresses` and `403` on `POST /warehouses`.
  - Test `operator` can `POST /recipient-addresses`, receives `403` on `POST /warehouses`, `POST /parcel-presets`, and `PATCH /carriers/fedex`.
  - Test `admin` setting a new warehouse `is_default=True` automatically clears `is_default` on the previous default warehouse.
  - Test `admin` toggling `PATCH /carriers/ups` (`is_enabled=False`, `rate_multiplier=1.25`).
- [ ] **Step 2: Run `pytest tests/test_reference_data.py -v` -> FAIL**
- [ ] **Step 3: Implement schemas, services, and routers for `warehouses` and `carriers`, mount in `main.py`**
- [ ] **Step 4: Run `pytest tests/test_reference_data.py -v` -> PASS and commit**

---

### Task 6: Mock Carrier Engine & PDF Label Renderer

**Files:**
- Create: `backend/app/carriers/base.py`
- Create: `backend/app/carriers/mocks.py`
- Create: `backend/app/labels/__init__.py`, `backend/app/labels/pdf.py`
- Test: `backend/tests/test_carriers_labels.py`

**Interfaces:**
- Produces:
  - `RateQuote`, `BookingResult`, `TrackingStep`, `CarrierProvider` ABC in `app/carriers/base.py`
  - `get_carrier_provider(code: str) -> CarrierProvider` in `app/carriers/mocks.py`
  - `render_label_pdf(shipment: Shipment) -> bytes` in `app/labels/pdf.py`

- [ ] **Step 1: Write failing tests in `backend/tests/test_carriers_labels.py`**
  - Test `FedExMock`, `UPSMock`, and `DHLMock` produce deterministic sorted `RateQuote` objects scaled by `rate_multiplier`.
  - Test `book_shipment` generates carrier-prefixed tracking numbers (`FDX-...`, `1Z...`, `DHL-...`).
  - Test `next_tracking_event` progresses `label_created -> picked_up -> in_transit -> out_for_delivery -> delivered`, and `force_exception=True` produces `exception` from `in_transit`/`out_for_delivery`.
  - Test `render_label_pdf` returns non-empty bytes starting with `b"%PDF-"` containing origin and recipient data cleanly.
- [ ] **Step 2: Run `pytest tests/test_carriers_labels.py -v` -> FAIL**
- [ ] **Step 3: Implement `carriers/base.py`, `carriers/mocks.py`, and `labels/pdf.py`**
- [ ] **Step 4: Run `pytest tests/test_carriers_labels.py -v` -> PASS and commit**

---

### Task 7: Shipment Lifecycle, Rate Shopping, Listing, Export & Label Endpoint

**Files:**
- Create: `backend/app/shipments/state_machine.py`
- Create: `backend/app/shipments/schemas.py`
- Create: `backend/app/shipments/service.py`
- Create: `backend/app/shipments/router.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_shipments.py`

**Interfaces:**
- Consumes: `CarrierProvider`, `get_carrier_provider`, `render_label_pdf`, `require_roles`, `Warehouse`, `RecipientAddress`, `CarrierConfig`
- Produces: All `/api/v1/shipments*` endpoints per Spec Section 6.2.

- [ ] **Step 1: Write failing tests in `backend/tests/test_shipments.py` (including all 5 Review Focus cases)**
  - Test `POST /shipments/rates` returns quotes only for enabled carriers; `viewer` gets `403`.
  - Test creating `draft`, editing `draft`, booking (`label_created`), downloading `/label.pdf` (`200`, `application/pdf`, `%PDF`), and rejecting `/label.pdf` on `draft` or `cancelled` with `409`.
  - Test booking with a disabled carrier returns `409` (`CARRIER_DISABLED`).
  - Test voiding `draft` and `label_created` succeeds (`cancelled`), while voiding after `picked_up` returns `409` (`INVALID_STATE_TRANSITION`).
  - Test updating a warehouse address after booking does NOT mutate `origin_snapshot` on the existing shipment.
  - Test `GET /shipments` search `q`, `status`, `carrier_code`, `warehouse_id`, `date_from`/`date_to`, `counts_by_status`, pagination, and `GET /shipments/export` CSV output.
  - Test `clone` creates a fresh `draft` and `advance-tracking` appends `ShipmentEvent` rows and updates status.
- [ ] **Step 2: Run `pytest tests/test_shipments.py -v` -> FAIL**
- [ ] **Step 3: Implement `state_machine.py`, `schemas.py`, `service.py`, `router.py`, mount in `main.py`**
- [ ] **Step 4: Run full backend test suite `pytest -v` -> ALL PASS and commit**

---

### Task 8: Frontend Auth, Shell Navigation, Role Guards & Settings Page

**Files:**
- Create: `frontend/src/auth/AuthContext.jsx`, `frontend/src/auth/RoleGuard.jsx`
- Create: `frontend/src/components/AppShell.jsx`, `ToastProvider.jsx`, `ConfirmDialog.jsx`, `StatusBadge.jsx`, `CarrierBadge.jsx`
- Create: `frontend/src/pages/LoginPage.jsx`, `frontend/src/pages/SettingsPage.jsx`
- Modify: `frontend/src/App.jsx`
- Test: `frontend/tests/AuthSettings.test.jsx`

**Interfaces:**
- Consumes: `apiFetch`, `/auth/login`, `/auth/me`, `/users`, `/warehouses`, `/parcel-presets`, `/carriers`
- Produces: Authenticated routing shell (`/` -> `/shipments`), `useAuth()`, `RoleGuard`, `useToast()`

- [ ] **Step 1: Write failing tests in `frontend/tests/AuthSettings.test.jsx`**
  - Test unauthenticated user redirects to `/login`.
  - Test `viewer` on `/settings` sees Warehouses/Presets/Carriers in read-only mode and does NOT see the Users & Roles tab or edit buttons.
  - Test `admin` sees Users & Roles tab and can submit carrier/warehouse updates.
- [ ] **Step 2: Run `npm test` -> FAIL**
- [ ] **Step 3: Implement AuthContext, RoleGuard, AppShell, shared badges/toast/dialog, LoginPage, SettingsPage, and routes in `App.jsx`**
- [ ] **Step 4: Run `npm test` -> PASS and commit**

---

### Task 9: Frontend Shipment Listing Page (`/shipments`)

**Files:**
- Create: `frontend/src/components/Pagination.jsx`
- Create: `frontend/src/pages/ShipmentListPage.jsx`
- Modify: `frontend/src/App.jsx`
- Test: `frontend/tests/ShipmentList.test.jsx`

**Interfaces:**
- Consumes: `GET /api/v1/shipments`, `GET /api/v1/shipments/export`, `POST /api/v1/shipments/{id}/clone`, `GET /api/v1/shipments/{id}/label.pdf`, `useAuth()`

- [ ] **Step 1: Write failing tests in `frontend/tests/ShipmentList.test.jsx`**
  - Test status summary tabs (`All`, `Draft`, `Label Created`, `Picked Up`, `In Transit`, `Out for Delivery`, `Exception`, `Delivered`, `Cancelled`) render counts and trigger filtered fetch.
  - Test search input + carrier filter update URL query params and call `/shipments?...`.
  - Test `viewer` does not see "+ New Shipment" or "Clone" buttons, while seeing "Export CSV" and "Download Label" for booked shipments.
- [ ] **Step 2: Run `npm test` -> FAIL**
- [ ] **Step 3: Implement `Pagination.jsx` and `ShipmentListPage.jsx`, wire into `App.jsx`**
- [ ] **Step 4: Run `npm test` -> PASS and commit**

---

### Task 10: Frontend Shipment Creation, Draft Edit & Shipment Detail Pages

**Files:**
- Create: `frontend/src/components/AddressForm.jsx`
- Create: `frontend/src/pages/ShipmentCreatePage.jsx`
- Create: `frontend/src/pages/ShipmentDetailPage.jsx`
- Modify: `frontend/src/App.jsx`
- Test: `frontend/tests/ShipmentCreateDetail.test.jsx`

**Interfaces:**
- Consumes: `POST /shipments/rates`, `POST /shipments`, `PATCH /shipments/{id}`, `POST /shipments/{id}/book`, `POST /shipments/{id}/void`, `POST /shipments/{id}/clone`, `POST /shipments/{id}/advance-tracking`, `GET /shipments/{id}/label.pdf`, `GET /recipient-addresses`, `GET /parcel-presets`, `GET /warehouses`

- [ ] **Step 1: Write failing tests in `frontend/tests/ShipmentCreateDetail.test.jsx`**
  - Test parcel preset auto-fills dimensions/weight and "Get Rates" displays sorted carrier rate cards.
  - Test validation prevents booking without a selected rate and submits `book_now: true` when rate selected.
  - Test `ShipmentDetailPage` renders tracking + audit timeline, disables/hides mutation actions for `viewer`, and calls `/void` or `/advance-tracking` for `operator`.
- [ ] **Step 2: Run `npm test` -> FAIL**
- [ ] **Step 3: Implement `AddressForm.jsx`, `ShipmentCreatePage.jsx`, and `ShipmentDetailPage.jsx`, wire `/shipments/new`, `/shipments/:id/edit`, `/shipments/:id` in `App.jsx`**
- [ ] **Step 4: Run `npm test` and `npm run build` -> PASS, then run full backend `pytest -v` -> PASS, and commit**

---

## Final Verification Gate
1. Backend: `backend\.venv\Scripts\python.exe -m pytest -v` passes all unit/integration tests with zero skipped assertions.
2. Frontend: `npm test` and `npm run build` in `frontend/` pass cleanly with zero errors.
3. End-to-end smoke check: seed DB (`py -3.12 -m app.seed`), start FastAPI + Vite, verify login, rate shopping, booking, PDF label download, listing filters, tracking progression, and role restrictions.
