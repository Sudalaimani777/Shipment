import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../src/App";
import { AuthProvider } from "../src/auth/AuthContext";
import { RoleGuard } from "../src/auth/RoleGuard";
import { CarrierBadge } from "../src/components/CarrierBadge";
import { ConfirmDialog } from "../src/components/ConfirmDialog";
import { StatusBadge } from "../src/components/StatusBadge";
import { ToastProvider, useToast } from "../src/components/ToastProvider";

const ADMIN_USER = {
  id: "user-admin-1",
  email: "admin@shipmentportal.local",
  full_name: "Portal Admin",
  role: "admin",
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
};

const VIEWER_USER = {
  id: "user-viewer-1",
  email: "viewer@shipmentportal.local",
  full_name: "Audit Viewer",
  role: "viewer",
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
};

const SAMPLE_WAREHOUSES = [
  {
    id: "wh-1",
    code: "WH-MAIN",
    name: "Main Fulfillment Center",
    contact_name: "Warehouse Operations",
    phone: "+1-555-0100",
    address_line1: "100 Logistics Way",
    address_line2: "Suite 200",
    city: "Austin",
    state: "TX",
    postal_code: "78701",
    country: "US",
    is_default: true,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
  },
];

const SAMPLE_PRESETS = [
  {
    id: "preset-1",
    name: "Small Box",
    length_cm: "20.00",
    width_cm: "15.00",
    height_cm: "10.00",
    default_weight_kg: "1.00",
    is_active: true,
  },
];

const SAMPLE_CARRIERS = [
  {
    id: "car-1",
    code: "fedex",
    display_name: "FedEx",
    is_enabled: true,
    rate_multiplier: "1.00",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "car-2",
    code: "ups",
    display_name: "UPS",
    is_enabled: true,
    rate_multiplier: "1.10",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "car-3",
    code: "dhl",
    display_name: "DHL Express",
    is_enabled: false,
    rate_multiplier: "1.25",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

function jsonResponse(body, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
}

function renderWithProviders(initialEntries = ["/"]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>
  );
}

describe("Auth, Navigation, Role Guards & Settings", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("redirects unauthenticated visits to /shipments to /login", async () => {
    renderWithProviders(["/shipments"]);
    expect(await screen.findByRole("heading", { name: /Shipment Portal/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sign In/i })).toBeInTheDocument();
  });

  it("redirects unauthenticated visits to /settings to /login", async () => {
    renderWithProviders(["/settings"]);
    expect(await screen.findByRole("heading", { name: /Shipment Portal/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sign In/i })).toBeInTheDocument();
  });

  it("submits /login form, calls POST /api/v1/auth/login, stores token, and navigates to /shipments", async () => {
    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/login") && init?.method === "POST") {
        return jsonResponse({
          access_token: "jwt-test-token",
          token_type: "bearer",
          user: ADMIN_USER,
        });
      }
      return jsonResponse({ error: { code: "NOT_FOUND", message: "Not found" } }, 404);
    });
    global.fetch = fetchMock;

    renderWithProviders(["/login"]);

    fireEvent.change(screen.getByLabelText(/Email/i), {
      target: { value: "admin@shipmentportal.local" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "Admin@123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Sign In/i }));

    await waitFor(() => {
      expect(localStorage.getItem("sp_token")).toBe("jwt-test-token");
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/login",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          email: "admin@shipmentportal.local",
          password: "Admin@123",
        }),
      })
    );

    expect(await screen.findByRole("heading", { name: /^Shipments$/i })).toBeInTheDocument();
    expect(screen.getByText("Portal Admin")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: /Main navigation/i });
    expect(within(nav).getByRole("link", { name: /\+ New Shipment/i })).toBeInTheDocument();
  });

  it("renders read-only Settings for viewer and hides + New Shipment and Users & Roles tab", async () => {
    localStorage.setItem("sp_token", "viewer-token");
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(VIEWER_USER);
      if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.endsWith("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
      if (url.endsWith("/users")) return jsonResponse({ error: { code: "FORBIDDEN", message: "Forbidden" } }, 403);
      return jsonResponse({}, 404);
    });
    global.fetch = fetchMock;

    renderWithProviders(["/settings"]);

    expect(await screen.findByText("Main Fulfillment Center")).toBeInTheDocument();

    // Viewer should NOT see + New Shipment in AppShell nav
    expect(screen.queryByRole("link", { name: /\+ New Shipment/i })).not.toBeInTheDocument();

    // Viewer should see Warehouses, Parcel Presets, Carriers tabs, but NOT Users & Roles
    expect(screen.getByRole("tab", { name: /Warehouses/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Parcel Presets/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Carriers/i })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /Users & Roles/i })).not.toBeInTheDocument();

    // Viewer should NOT see + Add Warehouse
    expect(screen.queryByRole("button", { name: /\+ Add Warehouse/i })).not.toBeInTheDocument();

    // Switch to Parcel Presets tab -> read-only
    fireEvent.click(screen.getByRole("tab", { name: /Parcel Presets/i }));
    expect(await screen.findByText("Small Box")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /\+ Add Preset/i })).not.toBeInTheDocument();

    // Switch to Carriers tab -> read-only (no Save button)
    fireEvent.click(screen.getByRole("tab", { name: /Carriers/i }));
    expect(await screen.findByRole("heading", { name: "FedEx" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Save$/i })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining("/users"), expect.anything());
  });

  it("allows admin on /settings to create a user and update a carrier config", async () => {
    localStorage.setItem("sp_token", "admin-token");
    const users = [ADMIN_USER, VIEWER_USER];

    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(ADMIN_USER);
      if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.endsWith("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.endsWith("/carriers") && (!init?.method || init.method === "GET")) {
        return jsonResponse(SAMPLE_CARRIERS);
      }
      if (url.endsWith("/carriers/fedex") && init?.method === "PATCH") {
        const body = JSON.parse(init.body);
        return jsonResponse({
          ...SAMPLE_CARRIERS[0],
          ...body,
          rate_multiplier: String(body.rate_multiplier ?? "1.00"),
        });
      }
      if (url.endsWith("/users") && (!init?.method || init.method === "GET")) {
        return jsonResponse(users);
      }
      if (url.endsWith("/users") && init?.method === "POST") {
        const body = JSON.parse(init.body);
        const created = {
          id: "user-new-1",
          email: body.email,
          full_name: body.full_name,
          role: body.role,
          is_active: true,
          created_at: "2026-01-02T00:00:00Z",
        };
        users.push(created);
        return jsonResponse(created, 201);
      }
      return jsonResponse({}, 404);
    });
    global.fetch = fetchMock;

    renderWithProviders(["/settings"]);

    // Wait for initial load
    expect(await screen.findByText("Main Fulfillment Center")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /\+ Add Warehouse/i })).toBeInTheDocument();

    // Open Users & Roles tab and create a new user
    const usersTab = screen.getByRole("tab", { name: /Users & Roles/i });
    fireEvent.click(usersTab);
    const tabPanel = screen.getByRole("tabpanel");
    expect(await within(tabPanel).findByText("admin@shipmentportal.local")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /\+ Add User/i }));
    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: "New Operator" },
    });
    fireEvent.change(screen.getByLabelText(/^Email$/i), {
      target: { value: "newop@shipmentportal.local" },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: "Secret123" },
    });
    fireEvent.change(screen.getByLabelText(/^Role$/i), {
      target: { value: "operator" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create User/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/users",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            full_name: "New Operator",
            email: "newop@shipmentportal.local",
            password: "Secret123",
            role: "operator",
          }),
        })
      );
    });
    expect(await screen.findByText("newop@shipmentportal.local")).toBeInTheDocument();

    // Switch to Carriers tab, toggle/edit FedEx, and save
    fireEvent.click(screen.getByRole("tab", { name: /Carriers/i }));
    const fedexCard = await screen.findByTestId("carrier-card-fedex");
    const enabledToggle = within(fedexCard).getByRole("checkbox", { name: /Enabled/i });
    const multiplierInput = within(fedexCard).getByLabelText(/Rate Multiplier/i);

    fireEvent.click(enabledToggle);
    fireEvent.change(multiplierInput, { target: { value: "1.35" } });
    fireEvent.click(within(fedexCard).getByRole("button", { name: /^Save$/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/carriers/fedex",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            is_enabled: false,
            rate_multiplier: 1.35,
          }),
        })
      );
    });
  });

  it("renders StatusBadge, CarrierBadge, ConfirmDialog, ToastProvider, and RoleGuard", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    function ToastTrigger() {
      const { showToast } = useToast();
      return (
        <button type="button" onClick={() => showToast("Saved settings", "success")}>
          Trigger Toast
        </button>
      );
    }

    render(
      <ToastProvider>
        <div>
          <StatusBadge status="draft" />
          <StatusBadge status="label_created" />
          <StatusBadge status="picked_up" />
          <StatusBadge status="in_transit" />
          <StatusBadge status="out_for_delivery" />
          <StatusBadge status="exception" />
          <StatusBadge status="delivered" />
          <StatusBadge status="cancelled" />
          <CarrierBadge carrierCode="fedex" />
          <CarrierBadge carrierCode="ups" />
          <CarrierBadge carrierCode="dhl" />
          <ConfirmDialog
            open
            title="Void Shipment"
            message="Are you sure?"
            confirmLabel="Void Now"
            danger
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
          <ToastTrigger />
        </div>
      </ToastProvider>
    );

    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.getByText("Label Created")).toBeInTheDocument();
    expect(screen.getByText("Picked Up")).toBeInTheDocument();
    expect(screen.getByText("In Transit")).toBeInTheDocument();
    expect(screen.getByText("Out for Delivery")).toBeInTheDocument();
    expect(screen.getByText("Exception")).toBeInTheDocument();
    expect(screen.getByText("Delivered")).toBeInTheDocument();
    expect(screen.getByText("Cancelled")).toBeInTheDocument();

    expect(screen.getByText("FedEx")).toBeInTheDocument();
    expect(screen.getByText("UPS")).toBeInTheDocument();
    expect(screen.getByText("DHL Express")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Void Now" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Trigger Toast" }));
    expect(screen.getByText("Saved settings")).toBeInTheDocument();

    // RoleGuard export check & viewer redirect from /shipments/new
    expect(typeof RoleGuard).toBe("function");
  });

  it("redirects viewer away from /shipments/new and clears session on 401 sp:unauthorized", async () => {
    localStorage.setItem("sp_token", "viewer-token");
    global.fetch = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(VIEWER_USER);
      return jsonResponse({}, 404);
    });

    renderWithProviders(["/shipments/new"]);
    expect(await screen.findByRole("heading", { name: /^Shipments$/i })).toBeInTheDocument();

    // Simulate 401 unauthorized event dispatched by apiFetch
    act(() => {
      window.dispatchEvent(new CustomEvent("sp:unauthorized"));
    });
    expect(await screen.findByRole("button", { name: /Sign In/i })).toBeInTheDocument();
    expect(localStorage.getItem("sp_token")).toBeNull();
  });
});
