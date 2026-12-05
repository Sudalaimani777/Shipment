import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../src/App";
import { AuthProvider } from "../src/auth/AuthContext";
import { ToastProvider } from "../src/components/ToastProvider";

const DISPATCHER_USER = {
  id: "user-disp-1",
  email: "dispatcher@shipmentportal.local",
  full_name: "Dispatcher",
  role: "DISPATCHER",
  permissions: ["shipments:read", "shipments:write", "documents:write"],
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

const SAMPLE_STATS = {
  total_shipments: 19,
  counts_by_status: {
    draft: 2,
    label_created: 3,
    picked_up: 1,
    in_transit: 4,
    out_for_delivery: 2,
    exception: 1,
    delivered: 5,
    cancelled: 1,
  },
  total_charges: "1250.50",
  currency: "USD",
};

const SAMPLE_TRACKED_SHIPMENT = {
  id: "shp-track-1",
  shipment_number: "SHP-2026-0042",
  order_reference: "ORD-9942",
  status: "in_transit",
  carrier_code: "fedex",
  service_level: "FedEx Ground",
  tracking_number: "FDX-77889900",
  origin_snapshot: {
    code: "WH-MAIN",
    name: "Main Fulfillment Center",
    city: "Austin",
    state: "TX",
    postal_code: "78701",
    country: "US",
  },
  recipient_snapshot: {
    contact_name: "Jane Doe",
    address_line1: "456 Market St",
    city: "San Francisco",
    state: "CA",
    postal_code: "94105",
    country: "US",
  },
  estimated_delivery_at: "2026-12-08T18:00:00Z",
  events: [
    {
      id: "evt-2",
      shipment_id: "shp-track-1",
      category: "tracking",
      status: "in_transit",
      location: "Dallas Hub, TX",
      description: "Arrived at regional sorting hub",
      occurred_at: "2026-12-06T09:30:00Z",
    },
    {
      id: "evt-1",
      shipment_id: "shp-track-1",
      category: "tracking",
      status: "picked_up",
      location: "Austin, TX",
      description: "Picked up by carrier",
      occurred_at: "2026-12-05T14:15:00Z",
    },
  ],
};

function jsonResponse(body, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
}

function renderRoutes(initialEntries = ["/"]) {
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

describe("DashboardPage (/), TrackingPage (/tracking), and AppShell Navigation", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("redirects unauthenticated visits to / and /tracking to /login", async () => {
    const { unmount } = renderRoutes(["/"]);
    expect(await screen.findByRole("button", { name: /Sign In/i })).toBeInTheDocument();
    unmount();

    renderRoutes(["/tracking"]);
    expect(await screen.findByRole("button", { name: /Sign In/i })).toBeInTheDocument();
  });

  it("renders DashboardPage at /, fetches /shipments/stats, shows KPIs, quick actions, and clickable status cards", async () => {
    localStorage.setItem("sp_token", "disp-token");
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/shipments/stats")) return jsonResponse(SAMPLE_STATS);
      if (url.endsWith("/warehouses")) return jsonResponse([]);
      if (url.endsWith("/carriers")) return jsonResponse([]);
      if (url.includes("/shipments?")) {
        return jsonResponse({
          items: [],
          total: 0,
          page: 1,
          page_size: 20,
          counts_by_status: SAMPLE_STATS.counts_by_status,
        });
      }
      return jsonResponse({}, 404);
    });
    global.fetch = fetchMock;

    renderRoutes(["/"]);

    expect(await screen.findByRole("heading", { name: /Dashboard/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/stats",
        expect.objectContaining({
          headers: expect.objectContaining({ Authorization: "Bearer disp-token" }),
        })
      );
    });

    // AppShell nav links
    const nav = screen.getByRole("navigation", { name: /Main navigation/i });
    expect(within(nav).getByRole("link", { name: /^Dashboard$/i })).toHaveAttribute("href", "/");
    expect(within(nav).getByRole("link", { name: /^Shipments$/i })).toHaveAttribute("href", "/shipments");
    expect(within(nav).getByRole("link", { name: /^Tracking$/i })).toHaveAttribute("href", "/tracking");
    expect(within(nav).getByRole("link", { name: /\+ New Shipment/i })).toHaveAttribute("href", "/shipments/new");
    expect(within(nav).getByRole("link", { name: /^Settings$/i })).toHaveAttribute("href", "/settings");

    // KPI summary cards: Total Shipments (19), Total Charges ($1,250.50), In Transit (1+4+2 = 7), Exceptions / Delivered (1 / 5)
    const kpiRegion = screen.getByTestId("dashboard-kpis");
    expect(within(kpiRegion).getByText("Total Shipments")).toBeInTheDocument();
    expect(within(kpiRegion).getByText("19")).toBeInTheDocument();
    expect(within(kpiRegion).getByText("Total Charges")).toBeInTheDocument();
    expect(within(kpiRegion).getByText(/\$1,250\.50|\$1250\.50/)).toBeInTheDocument();
    expect(within(kpiRegion).getByText("In Transit")).toBeInTheDocument();
    expect(within(kpiRegion).getByText("7")).toBeInTheDocument();
    expect(within(kpiRegion).getByText(/Exceptions \/ Delivered/i)).toBeInTheDocument();

    // Quick action links
    const quickActions = screen.getByTestId("dashboard-quick-actions");
    expect(within(quickActions).getByRole("link", { name: /Shipments/i })).toHaveAttribute("href", "/shipments");
    expect(within(quickActions).getByRole("link", { name: /Track/i })).toHaveAttribute("href", "/tracking");
    expect(within(quickActions).getByRole("link", { name: /\+ New Shipment/i })).toHaveAttribute(
      "href",
      "/shipments/new"
    );

    // Status breakdown cards for all 8 statuses linking to /shipments?status=<status>
    const statusGrid = screen.getByTestId("dashboard-status-breakdown");
    const expectedStatuses = [
      { key: "draft", count: "2" },
      { key: "label_created", count: "3" },
      { key: "picked_up", count: "1" },
      { key: "in_transit", count: "4" },
      { key: "out_for_delivery", count: "2" },
      { key: "exception", count: "1" },
      { key: "delivered", count: "5" },
      { key: "cancelled", count: "1" },
    ];

    for (const { key, count } of expectedStatuses) {
      const card = within(statusGrid).getByTestId(`status-card-${key}`);
      expect(card).toHaveAttribute("href", `/shipments?status=${key}`);
      expect(within(card).getByText(count)).toBeInTheDocument();
    }

    // Clicking a status card navigates to /shipments?status=in_transit
    fireEvent.click(within(statusGrid).getByTestId("status-card-in_transit"));
    expect(await screen.findByRole("heading", { name: /^Shipments$/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/v1\/shipments\?.*status=in_transit/),
        expect.anything()
      );
    });
  });

  it("hides + New Shipment quick action and nav link for VIEWER without shipments:write", async () => {
    localStorage.setItem("sp_token", "viewer-token");
    global.fetch = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(VIEWER_USER);
      if (url.endsWith("/shipments/stats")) return jsonResponse(SAMPLE_STATS);
      return jsonResponse({}, 404);
    });

    renderRoutes(["/"]);

    expect(await screen.findByRole("heading", { name: /Dashboard/i })).toBeInTheDocument();
    await screen.findByTestId("dashboard-kpis");

    const nav = screen.getByRole("navigation", { name: /Main navigation/i });
    expect(within(nav).queryByRole("link", { name: /\+ New Shipment/i })).not.toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: /^Tracking$/i })).toBeInTheDocument();

    const quickActions = screen.getByTestId("dashboard-quick-actions");
    expect(within(quickActions).queryByRole("link", { name: /\+ New Shipment/i })).not.toBeInTheDocument();
  });

  it("shows error state and retries loading stats on DashboardPage", async () => {
    localStorage.setItem("sp_token", "disp-token");
    let statsCallCount = 0;
    global.fetch = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/shipments/stats")) {
        statsCallCount += 1;
        if (statsCallCount === 1) {
          return jsonResponse({ error: { code: "SERVER_ERROR", message: "Stats unavailable" } }, 500);
        }
        return jsonResponse(SAMPLE_STATS);
      }
      return jsonResponse({}, 404);
    });

    renderRoutes(["/"]);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Stats unavailable/i);

    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));
    expect(await screen.findByTestId("dashboard-kpis")).toBeInTheDocument();
    expect(screen.getByText("19")).toBeInTheDocument();
  });

  it("searches tracking number on TrackingPage, displays shipment summary, chronological timeline, and handles 404", async () => {
    localStorage.setItem("sp_token", "disp-token");
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/shipments/track/FDX-77889900")) {
        return jsonResponse(SAMPLE_TRACKED_SHIPMENT);
      }
      if (url.endsWith("/shipments/track/UNKNOWN-999")) {
        return jsonResponse(
          { error: { code: "NOT_FOUND", message: "Tracking number not found" } },
          404
        );
      }
      return jsonResponse({}, 404);
    });
    global.fetch = fetchMock;

    renderRoutes(["/tracking"]);

    expect(await screen.findByRole("heading", { name: /Track Shipment/i })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining("/shipments/track/"), expect.anything());

    const input = screen.getByLabelText(/Tracking Number/i);
    const submitBtn = screen.getByRole("button", { name: /Track Shipment/i });

    fireEvent.change(input, { target: { value: "  FDX-77889900  " } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/track/FDX-77889900",
        expect.objectContaining({
          headers: expect.objectContaining({ Authorization: "Bearer disp-token" }),
        })
      );
    });

    expect(await screen.findByText("SHP-2026-0042")).toBeInTheDocument();
    expect(screen.getByText("ORD-9942")).toBeInTheDocument();
    expect(screen.getByText("FedEx")).toBeInTheDocument();
    expect(screen.getByText("Main Fulfillment Center")).toBeInTheDocument();
    expect(screen.getByText("Jane Doe")).toBeInTheDocument();
    expect(screen.getByText(/Austin, TX 78701/i)).toBeInTheDocument();
    expect(screen.getByText(/San Francisco, CA 94105/i)).toBeInTheDocument();

    const detailLink = screen.getByRole("link", { name: /View Full Shipment/i });
    expect(detailLink).toHaveAttribute("href", "/shipments/shp-track-1");

    // Chronological order: evt-1 (Dec 5) before evt-2 (Dec 6)
    const timeline = screen.getByTestId("tracking-timeline");
    const items = within(timeline).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Picked up by carrier");
    expect(items[1]).toHaveTextContent("Arrived at regional sorting hub");

    // Searching unknown tracking number clears previous result and shows clean 404 state
    fireEvent.change(input, { target: { value: "UNKNOWN-999" } });
    fireEvent.click(submitBtn);

    expect(await screen.findByText(/No shipment found/i)).toBeInTheDocument();
    expect(screen.queryByText("SHP-2026-0042")).not.toBeInTheDocument();
  });

  it("encodes tracking numbers and renders error alert on non-404 API failure in TrackingPage", async () => {
    localStorage.setItem("sp_token", "disp-token");
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/shipments/track/TRK%2F2026%201")) {
        return jsonResponse(
          { error: { code: "SERVER_ERROR", message: "Tracking service down" } },
          500
        );
      }
      return jsonResponse({}, 404);
    });
    global.fetch = fetchMock;

    renderRoutes(["/tracking"]);

    const input = await screen.findByLabelText(/Tracking Number/i);
    fireEvent.change(input, { target: { value: "TRK/2026 1" } });
    fireEvent.click(screen.getByRole("button", { name: /Track Shipment/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/track/TRK%2F2026%201",
        expect.anything()
      );
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Tracking service down/i);
  });
});
