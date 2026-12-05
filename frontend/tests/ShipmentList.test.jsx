import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../src/App";
import { AuthProvider } from "../src/auth/AuthContext";
import { ToastProvider } from "../src/components/ToastProvider";

const ADMIN_USER = {
  id: "user-admin-1",
  email: "admin@shipmentportal.local",
  full_name: "Admin",
  role: "ADMIN",
  permissions: ["shipments:read", "shipments:write", "shipments:status", "shipments:delete", "documents:write"],
  is_active: true,
};

const MANAGER_USER = {
  id: "user-mgr-1",
  email: "manager@shipmentportal.local",
  full_name: "Manager",
  role: "MANAGER",
  permissions: ["shipments:read", "shipments:write", "shipments:status", "shipments:delete", "documents:write"],
  is_active: true,
};

const DISPATCHER_USER = {
  id: "user-disp-1",
  email: "dispatcher@shipmentportal.local",
  full_name: "Dispatcher",
  role: "DISPATCHER",
  permissions: ["shipments:read", "shipments:write", "documents:write"],
  is_active: true,
};

const DRIVER_USER = {
  id: "user-driver-1",
  email: "driver@shipmentportal.local",
  full_name: "Driver",
  role: "DRIVER",
  permissions: ["shipments:read", "shipments:status"],
  is_active: true,
};

const VIEWER_USER = {
  id: "user-viewer-1",
  email: "viewer@shipmentportal.local",
  full_name: "Audit Viewer",
  role: "VIEWER",
  permissions: ["shipments:read"],
  is_active: true,
};

const SAMPLE_WAREHOUSES = [
  {
    id: "wh-1",
    code: "WH-MAIN",
    name: "Main Fulfillment Center",
    city: "Austin",
    state: "TX",
    is_active: true,
  },
  {
    id: "wh-2",
    code: "WH-EAST",
    name: "East Coast Hub",
    city: "Newark",
    state: "NJ",
    is_active: true,
  },
];

const SAMPLE_CARRIERS = [
  { id: "car-1", code: "fedex", display_name: "FedEx", is_enabled: true },
  { id: "car-2", code: "ups", display_name: "UPS", is_enabled: true },
  { id: "car-3", code: "dhl", display_name: "DHL Express", is_enabled: true },
];

const SAMPLE_COUNTS = {
  draft: 2,
  label_created: 3,
  picked_up: 1,
  in_transit: 4,
  out_for_delivery: 1,
  exception: 1,
  delivered: 5,
  cancelled: 2,
};

const SAMPLE_SHIPMENTS = [
  {
    id: "shp-1",
    shipment_number: "SHP-2026-0001",
    order_reference: "ORD-1001",
    status: "label_created",
    origin_warehouse_id: "wh-1",
    origin_snapshot: { code: "WH-MAIN", city: "Austin", state: "TX" },
    recipient_snapshot: { contact_name: "Alice Smith", city: "Seattle", state: "WA" },
    carrier_code: "fedex",
    service_level: "FedEx Ground",
    rate_amount: "14.50",
    currency: "USD",
    tracking_number: "FDX123456789",
    created_at: "2026-03-01T10:00:00Z",
  },
  {
    id: "shp-2",
    shipment_number: "SHP-2026-0002",
    order_reference: "ORD-1002",
    status: "draft",
    origin_warehouse_id: "wh-1",
    origin_snapshot: { code: "WH-MAIN", city: "Austin", state: "TX" },
    recipient_snapshot: { contact_name: "Bob Jones", city: "Denver", state: "CO" },
    carrier_code: null,
    service_level: null,
    rate_amount: null,
    currency: "USD",
    tracking_number: null,
    created_at: "2026-03-02T11:00:00Z",
  },
  {
    id: "shp-3",
    shipment_number: "SHP-2026-0003",
    order_reference: "ORD-1003",
    status: "cancelled",
    origin_warehouse_id: "wh-2",
    origin_snapshot: { code: "WH-EAST", city: "Newark", state: "NJ" },
    recipient_snapshot: { contact_name: "Carol Lee", city: "Miami", state: "FL" },
    carrier_code: "ups",
    service_level: "UPS Next Day Air",
    rate_amount: "32.00",
    currency: "USD",
    tracking_number: "1Z999AA101",
    created_at: "2026-03-03T12:00:00Z",
  },
];

function jsonResponse(body, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
}

function blobResponse(text, contentType, filename) {
  const blob = new Blob([text], { type: contentType });
  return Promise.resolve({
    ok: true,
    status: 200,
    headers: {
      get: (name) =>
        name.toLowerCase() === "content-disposition"
          ? `attachment; filename="${filename}"`
          : contentType,
    },
    blob: async () => blob,
  });
}

function renderShipmentsRoute(initialEntries = ["/shipments"]) {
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

describe("ShipmentListPage (/shipments)", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("sp_token", "test-jwt-token");
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders all 9 status tabs with counts from counts_by_status and clicking a tab filters by status", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
      if (url.includes("/shipments")) {
        return jsonResponse({
          items: SAMPLE_SHIPMENTS,
          total: 19,
          page: 1,
          page_size: 20,
          counts_by_status: SAMPLE_COUNTS,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShipmentsRoute(["/shipments?page=2"]);

    expect(await screen.findByText("SHP-2026-0001")).toBeInTheDocument();

    const tablist = screen.getByRole("tablist", { name: /Shipment status/i });
    const expectedTabs = [
      ["All", "19"],
      ["Draft", "2"],
      ["Label Created", "3"],
      ["Picked Up", "1"],
      ["In Transit", "4"],
      ["Out for Delivery", "1"],
      ["Exception", "1"],
      ["Delivered", "5"],
      ["Cancelled", "2"],
    ];

    for (const [label, count] of expectedTabs) {
      const tab = within(tablist).getByRole("tab", { name: new RegExp(label, "i") });
      expect(tab).toBeInTheDocument();
      expect(within(tab).getByText(count)).toBeInTheDocument();
    }

    fireEvent.click(within(tablist).getByRole("tab", { name: /In Transit/i }));

    await waitFor(() => {
      const shipmentCalls = fetchMock.mock.calls
        .map(([u]) => u)
        .filter((u) => u.includes("/api/v1/shipments?"));
      expect(
        shipmentCalls.some((u) => u.includes("status=in_transit") && u.includes("page=1"))
      ).toBe(true);
    });
  });

  it("updates query params and fetches /shipments when changing search input and carrier filter", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
      if (url.includes("/shipments")) {
        return jsonResponse({
          items: SAMPLE_SHIPMENTS,
          total: 3,
          page: 1,
          page_size: 20,
          counts_by_status: SAMPLE_COUNTS,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShipmentsRoute(["/shipments"]);

    expect(await screen.findByText("SHP-2026-0001")).toBeInTheDocument();

    const searchInput = screen.getByLabelText(/Search shipments/i);
    fireEvent.change(searchInput, { target: { value: "FDX123" } });

    const carrierSelect = screen.getByLabelText(/Carrier/i);
    fireEvent.change(carrierSelect, { target: { value: "fedex" } });

    await waitFor(() => {
      const shipmentCalls = fetchMock.mock.calls
        .map(([u]) => u)
        .filter((u) => u.includes("/api/v1/shipments?"));
      expect(
        shipmentCalls.some(
          (u) => u.includes("q=FDX123") && u.includes("carrier_code=fedex")
        )
      ).toBe(true);
    });
  });

  it("hides + New Shipment and Clone for viewer while showing Export CSV and Download Label only on booked shipments", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(VIEWER_USER);
      if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
      if (url.includes("/shipments")) {
        return jsonResponse({
          items: SAMPLE_SHIPMENTS,
          total: 3,
          page: 1,
          page_size: 20,
          counts_by_status: SAMPLE_COUNTS,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShipmentsRoute(["/shipments"]);

    expect(await screen.findByText("SHP-2026-0001")).toBeInTheDocument();

    // Viewer should NOT see + New Shipment or Clone
    expect(screen.queryByRole("link", { name: /\+ New Shipment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Clone$/i })).not.toBeInTheDocument();

    // Viewer SHOULD see Export CSV
    expect(screen.getByRole("button", { name: /Export CSV/i })).toBeInTheDocument();

    // Row 1 (label_created) has Download Label; Row 2 (draft) & Row 3 (cancelled) do NOT
    const row1 = screen.getByText("SHP-2026-0001").closest("tr");
    const row2 = screen.getByText("SHP-2026-0002").closest("tr");
    const row3 = screen.getByText("SHP-2026-0003").closest("tr");

    expect(within(row1).getByRole("button", { name: /Download Label/i })).toBeInTheDocument();
    expect(within(row2).queryByRole("button", { name: /Download Label/i })).not.toBeInTheDocument();
    expect(within(row3).queryByRole("button", { name: /Download Label/i })).not.toBeInTheDocument();
  });

  it("calls /shipments/export with active filters via apiFetch when clicking Export CSV", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(VIEWER_USER);
      if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
      if (url.includes("/shipments/export")) {
        return blobResponse("shipment_number,status\nSHP-2026-0001,label_created\n", "text/csv", "shipments.csv");
      }
      if (url.includes("/shipments")) {
        return jsonResponse({
          items: [SAMPLE_SHIPMENTS[0]],
          total: 1,
          page: 1,
          page_size: 20,
          counts_by_status: SAMPLE_COUNTS,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const createObjectURL = vi.fn(() => "blob:mock-csv-url");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderShipmentsRoute(["/shipments?status=label_created&carrier_code=fedex"]);

    expect(await screen.findByText("SHP-2026-0001")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Export CSV/i }));

    await waitFor(() => {
      const exportCall = fetchMock.mock.calls.find(([u]) => u.includes("/api/v1/shipments/export"));
      expect(exportCall).toBeDefined();
      expect(exportCall[0]).toContain("status=label_created");
      expect(exportCall[0]).toContain("carrier_code=fedex");
      expect(exportCall[1].headers.Authorization).toBe("Bearer test-jwt-token");
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("calls POST /shipments/{id}/clone when dispatcher clicks Clone and navigates to edit page", async () => {
    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
      if (url.endsWith("/shipments/shp-1/clone") && init?.method === "POST") {
        return jsonResponse({
          ...SAMPLE_SHIPMENTS[0],
          id: "shp-cloned-99",
          shipment_number: "SHP-2026-0099",
          status: "draft",
        }, 201);
      }
      if (url.includes("/shipments")) {
        return jsonResponse({
          items: SAMPLE_SHIPMENTS,
          total: 3,
          page: 1,
          page_size: 20,
          counts_by_status: SAMPLE_COUNTS,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShipmentsRoute(["/shipments"]);

    expect(await screen.findByText("SHP-2026-0001")).toBeInTheDocument();
    expect(within(screen.getByRole("main")).getByRole("link", { name: /\+ New Shipment/i })).toBeInTheDocument();

    const row1 = screen.getByText("SHP-2026-0001").closest("tr");
    fireEvent.click(within(row1).getByRole("button", { name: /^Clone$/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/shp-1/clone",
        expect.objectContaining({ method: "POST" })
      );
    });

    expect(await screen.findByRole("heading", { name: /Edit Shipment/i })).toBeInTheDocument();
  });

  it("renders pagination controls when total > page_size and fetches requested page", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
      if (url.includes("/shipments")) {
        const pageMatch = url.match(/page=(\d+)/);
        const page = pageMatch ? Number(pageMatch[1]) : 1;
        return jsonResponse({
          items: SAMPLE_SHIPMENTS,
          total: 45,
          page,
          page_size: 20,
          counts_by_status: SAMPLE_COUNTS,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShipmentsRoute(["/shipments"]);

    expect(await screen.findByText("SHP-2026-0001")).toBeInTheDocument();
    expect(screen.getByText(/Showing 1–20 of 45/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "2" }));

    await waitFor(() => {
      const shipmentCalls = fetchMock.mock.calls
        .map(([u]) => u)
        .filter((u) => u.includes("/api/v1/shipments?"));
      expect(shipmentCalls.some((u) => u.includes("page=2"))).toBe(true);
    });
  });

  it("supports warehouse, date, sort filters and Clear Filters button", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
      if (url.includes("/shipments")) {
        return jsonResponse({
          items: SAMPLE_SHIPMENTS,
          total: 3,
          page: 1,
          page_size: 20,
          counts_by_status: SAMPLE_COUNTS,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShipmentsRoute(["/shipments"]);
    expect(await screen.findByText("SHP-2026-0001")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Origin Warehouse/i), { target: { value: "wh-2" } });
    fireEvent.change(screen.getByLabelText(/Date From/i), { target: { value: "2026-03-01" } });
    fireEvent.change(screen.getByLabelText(/Date To/i), { target: { value: "2026-03-10" } });
    fireEvent.change(screen.getByLabelText(/Sort By/i), { target: { value: "rate_amount" } });
    fireEvent.change(screen.getByLabelText(/Sort Direction/i), { target: { value: "asc" } });

    await waitFor(() => {
      const shipmentCalls = fetchMock.mock.calls
        .map(([u]) => u)
        .filter((u) => u.includes("/api/v1/shipments?"));
      expect(
        shipmentCalls.some(
          (u) =>
            u.includes("warehouse_id=wh-2") &&
            u.includes("date_from=2026-03-01") &&
            u.includes("date_to=2026-03-10") &&
            u.includes("sort_by=rate_amount") &&
            u.includes("sort_dir=asc")
        )
      ).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: /Clear Filters/i }));

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Clear Filters/i })).not.toBeInTheDocument();
    });
  });

  it("downloads label PDF via apiFetch and handles empty & retryable error states", async () => {
    let failShipments = true;
    let returnEmpty = false;
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(VIEWER_USER);
      if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
      if (url.endsWith("/shipments/shp-1/label.pdf")) {
        return blobResponse("%PDF-1.4", "application/pdf", "SHP-2026-0001-label.pdf");
      }
      if (url.includes("/shipments")) {
        if (failShipments) {
          return jsonResponse(
            { error: { code: "SERVER_ERROR", message: "Backend unavailable" } },
            500
          );
        }
        return jsonResponse({
          items: returnEmpty ? [] : [SAMPLE_SHIPMENTS[0]],
          total: returnEmpty ? 0 : 1,
          page: 1,
          page_size: 20,
          counts_by_status: SAMPLE_COUNTS,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const createObjectURL = vi.fn(() => "blob:mock-pdf-url");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderShipmentsRoute(["/shipments"]);

    // Error banner & Retry
    expect(await screen.findByRole("alert")).toHaveTextContent("Backend unavailable");
    failShipments = false;
    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));

    expect(await screen.findByText("SHP-2026-0001")).toBeInTheDocument();

    // Download Label
    fireEvent.click(screen.getByRole("button", { name: /Download Label/i }));
    await waitFor(() => {
      const labelCall = fetchMock.mock.calls.find(([u]) =>
        u.endsWith("/api/v1/shipments/shp-1/label.pdf")
      );
      expect(labelCall).toBeDefined();
      expect(labelCall[1].headers.Authorization).toBe("Bearer test-jwt-token");
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
    });

    // Empty state when status filter returns 0 items
    returnEmpty = true;
    const tablist = screen.getByRole("tablist", { name: /Shipment status/i });
    fireEvent.click(within(tablist).getByRole("tab", { name: /Exception/i }));
    expect(await screen.findByText("No shipments found")).toBeInTheDocument();
  });

  it("hides + New Shipment and Clone for DRIVER while keeping Export CSV, View, and Download Label", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DRIVER_USER);
      if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
      if (url.includes("/shipments")) {
        return jsonResponse({
          items: SAMPLE_SHIPMENTS,
          total: 3,
          page: 1,
          page_size: 20,
          counts_by_status: SAMPLE_COUNTS,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShipmentsRoute(["/shipments"]);

    expect(await screen.findByText("SHP-2026-0001")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /\+ New Shipment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Clone$/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Export CSV/i })).toBeInTheDocument();

    const row1 = screen.getByText("SHP-2026-0001").closest("tr");
    expect(within(row1).getByRole("link", { name: /^View$/i })).toBeInTheDocument();
    expect(within(row1).getByRole("button", { name: /Download Label/i })).toBeInTheDocument();
  });

  it("hides Delete button for DISPATCHER, DRIVER, and VIEWER while showing it for MANAGER and ADMIN", async () => {
    for (const user of [DISPATCHER_USER, DRIVER_USER, VIEWER_USER]) {
      const fetchMock = vi.fn().mockImplementation((url) => {
        if (url.endsWith("/auth/me")) return jsonResponse(user);
        if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
        if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
        if (url.includes("/shipments")) {
          return jsonResponse({
            items: [SAMPLE_SHIPMENTS[0]],
            total: 1,
            page: 1,
            page_size: 20,
            counts_by_status: SAMPLE_COUNTS,
          });
        }
        return jsonResponse({}, 404);
      });
      vi.stubGlobal("fetch", fetchMock);

      const { unmount } = renderShipmentsRoute(["/shipments"]);
      expect(await screen.findByText("SHP-2026-0001")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Delete$/i })).not.toBeInTheDocument();
      unmount();
    }

    for (const user of [MANAGER_USER, ADMIN_USER]) {
      const fetchMock = vi.fn().mockImplementation((url) => {
        if (url.endsWith("/auth/me")) return jsonResponse(user);
        if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
        if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
        if (url.includes("/shipments")) {
          return jsonResponse({
            items: [SAMPLE_SHIPMENTS[0]],
            total: 1,
            page: 1,
            page_size: 20,
            counts_by_status: SAMPLE_COUNTS,
          });
        }
        return jsonResponse({}, 404);
      });
      vi.stubGlobal("fetch", fetchMock);

      const { unmount } = renderShipmentsRoute(["/shipments"]);
      expect(await screen.findByText("SHP-2026-0001")).toBeInTheDocument();
      const row1 = screen.getByText("SHP-2026-0001").closest("tr");
      expect(within(row1).getByRole("button", { name: /^Delete$/i })).toBeInTheDocument();
      unmount();
    }
  });

  it("opens ConfirmDialog and calls DELETE /shipments/{id} then refreshes list when MANAGER confirms Delete", async () => {
    let items = [...SAMPLE_SHIPMENTS];
    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(MANAGER_USER);
      if (url.endsWith("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.endsWith("/carriers")) return jsonResponse(SAMPLE_CARRIERS);
      if (url.endsWith("/shipments/shp-1") && init?.method === "DELETE") {
        items = items.filter((item) => item.id !== "shp-1");
        return Promise.resolve({ ok: true, status: 204, json: async () => null });
      }
      if (url.includes("/shipments")) {
        return jsonResponse({
          items,
          total: items.length,
          page: 1,
          page_size: 20,
          counts_by_status: SAMPLE_COUNTS,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShipmentsRoute(["/shipments"]);

    expect(await screen.findByText("SHP-2026-0001")).toBeInTheDocument();
    const row1 = screen.getByText("SHP-2026-0001").closest("tr");
    fireEvent.click(within(row1).getByRole("button", { name: /^Delete$/i }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/SHP-2026-0001/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /Confirm Delete/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/shp-1",
        expect.objectContaining({ method: "DELETE" })
      );
    });

    await waitFor(() => {
      expect(screen.queryByText("SHP-2026-0001")).not.toBeInTheDocument();
    });
  });
});
