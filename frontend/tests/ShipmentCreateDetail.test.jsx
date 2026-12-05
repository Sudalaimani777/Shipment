import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../src/App";
import { AuthProvider } from "../src/auth/AuthContext";
import { ToastProvider } from "../src/components/ToastProvider";
import { ShipmentCreatePage } from "../src/pages/ShipmentCreatePage";

const MANAGER_USER = {
  id: "user-mgr-1",
  email: "manager@shipmentportal.local",
  full_name: "Manager",
  role: "MANAGER",
  permissions: [
    "shipments:read",
    "shipments:write",
    "shipments:status",
    "shipments:delete",
    "documents:write",
  ],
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
    code: "WH-EAST",
    name: "East Coast Hub",
    contact_name: "East Ops",
    phone: "+1-555-0200",
    address_line1: "200 Harbor Rd",
    address_line2: null,
    city: "Newark",
    state: "NJ",
    postal_code: "07102",
    country: "US",
    is_default: false,
    is_active: true,
  },
  {
    id: "wh-2",
    code: "WH-MAIN",
    name: "Main Fulfillment Center",
    contact_name: "Main Ops",
    phone: "+1-555-0100",
    address_line1: "100 Logistics Way",
    address_line2: "Suite 200",
    city: "Austin",
    state: "TX",
    postal_code: "78701",
    country: "US",
    is_default: true,
    is_active: true,
  },
];

const SAMPLE_PRESETS = [
  {
    id: "preset-1",
    name: "Small Box",
    length_cm: "20.00",
    width_cm: "15.00",
    height_cm: "10.00",
    default_weight_kg: "1.25",
    is_active: true,
  },
  {
    id: "preset-2",
    name: "Medium Box",
    length_cm: "35.00",
    width_cm: "25.00",
    height_cm: "20.00",
    default_weight_kg: "3.50",
    is_active: true,
  },
];

const SAMPLE_RECIPIENTS = [
  {
    id: "rec-1",
    label: "Seattle Receiving",
    contact_name: "Alice Smith",
    phone: "+1-206-555-0144",
    email: "alice@example.com",
    address_line1: "450 Pine St",
    address_line2: "Floor 3",
    city: "Seattle",
    state: "WA",
    postal_code: "98101",
    country: "US",
  },
];

const SAMPLE_QUOTES = [
  {
    carrier_code: "fedex",
    carrier_name: "FedEx",
    service_level: "FedEx 2Day",
    rate_amount: "24.80",
    currency: "USD",
    estimated_days: 2,
    estimated_delivery_at: "2026-04-12T18:00:00Z",
  },
  {
    carrier_code: "ups",
    carrier_name: "UPS",
    service_level: "UPS Ground",
    rate_amount: "11.25",
    currency: "USD",
    estimated_days: 4,
    estimated_delivery_at: "2026-04-14T18:00:00Z",
  },
  {
    carrier_code: "dhl",
    carrier_name: "DHL Express",
    service_level: "DHL Express Worldwide",
    rate_amount: "39.50",
    currency: "USD",
    estimated_days: 1,
    estimated_delivery_at: "2026-04-11T18:00:00Z",
  },
];

const BOOKED_SHIPMENT_DETAIL = {
  id: "shp-101",
  shipment_number: "SHP-2026-0101",
  order_reference: "ORD-7788",
  status: "label_created",
  origin_warehouse_id: "wh-2",
  origin_snapshot: {
    id: "wh-2",
    code: "WH-MAIN",
    name: "Main Fulfillment Center",
    contact_name: "Main Ops",
    phone: "+1-555-0100",
    address_line1: "100 Logistics Way",
    address_line2: "Suite 200",
    city: "Austin",
    state: "TX",
    postal_code: "78701",
    country: "US",
  },
  recipient_snapshot: {
    label: "Seattle Receiving",
    contact_name: "Alice Smith",
    phone: "+1-206-555-0144",
    email: "alice@example.com",
    address_line1: "450 Pine St",
    address_line2: "Floor 3",
    city: "Seattle",
    state: "WA",
    postal_code: "98101",
    country: "US",
  },
  weight_kg: "3.50",
  length_cm: "35.00",
  width_cm: "25.00",
  height_cm: "20.00",
  shipment_type: "FREIGHT",
  mode: "AIR",
  priority: "EXPRESS",
  packages_count: 2,
  volumetric_weight_kg: "7.00",
  driver_name: "Marcus Vance",
  driver_phone: "+1-555-0199",
  shipment_date: "2026-04-10",
  delivery_date: "2026-04-14",
  base_charge: "25.00",
  fuel_surcharge: "4.50",
  insurance_fee: "2.50",
  tax_amount: "3.20",
  subtotal_charges: "32.00",
  total_charges: "35.20",
  carrier_code: "ups",
  service_level: "UPS Ground",
  rate_amount: "11.25",
  currency: "USD",
  tracking_number: "1Z999AA10123456784",
  estimated_delivery_at: "2026-04-14T18:00:00Z",
  created_by: "user-op-1",
  booked_at: "2026-04-10T10:05:00Z",
  voided_at: null,
  created_at: "2026-04-10T10:00:00Z",
  updated_at: "2026-04-10T10:05:00Z",
  events: [
    {
      id: "evt-1",
      shipment_id: "shp-101",
      category: "audit",
      status: "label_created",
      location: null,
      description: "Shipment created and booked (UPS - UPS Ground)",
      actor_user_id: "user-op-1",
      occurred_at: "2026-04-10T10:05:00Z",
    },
    {
      id: "evt-2",
      shipment_id: "shp-101",
      category: "tracking",
      status: "label_created",
      location: "Austin, TX",
      description: "Shipping label created. Tracking #1Z999AA10123456784",
      actor_user_id: "user-op-1",
      occurred_at: "2026-04-10T10:05:01Z",
    },
  ],
};

const DRAFT_SHIPMENT_DETAIL = {
  ...BOOKED_SHIPMENT_DETAIL,
  id: "shp-draft-202",
  shipment_number: "SHP-2026-0202",
  order_reference: "ORD-2020",
  status: "draft",
  carrier_code: null,
  service_level: null,
  rate_amount: null,
  tracking_number: null,
  estimated_delivery_at: null,
  booked_at: null,
  events: [
    {
      id: "evt-draft-1",
      shipment_id: "shp-draft-202",
      category: "audit",
      status: "draft",
      location: null,
      description: "Shipment draft created",
      actor_user_id: "user-op-1",
      occurred_at: "2026-04-10T09:00:00Z",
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

function renderRoute(initialEntries) {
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

function fillValidRecipientForm() {
  fireEvent.change(screen.getByLabelText(/Contact Name/i), {
    target: { value: "Alice Smith" },
  });
  fireEvent.change(screen.getByLabelText(/^Phone/i), {
    target: { value: "+1-206-555-0144" },
  });
  fireEvent.change(screen.getByLabelText(/Address Line 1/i), {
    target: { value: "450 Pine St" },
  });
  fireEvent.change(screen.getByLabelText(/City/i), {
    target: { value: "Seattle" },
  });
  fireEvent.change(screen.getByLabelText(/State/i), {
    target: { value: "WA" },
  });
  fireEvent.change(screen.getByLabelText(/Postal Code/i), {
    target: { value: "98101" },
  });
}

describe("ShipmentCreatePage & ShipmentDetailPage", () => {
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

  it("auto-selects default warehouse, auto-fills parcel preset dimensions, calls POST /shipments/rates, and renders sorted rate cards", async () => {
    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.includes("/recipient-addresses")) return jsonResponse(SAMPLE_RECIPIENTS);
      if (url.endsWith("/shipments/rates") && init?.method === "POST") {
        return jsonResponse(SAMPLE_QUOTES);
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/new"]);

    expect(await screen.findByRole("heading", { name: /Create Shipment/i })).toBeInTheDocument();

    // Default warehouse (wh-2: WH-MAIN) should be auto-selected
    const warehouseSelect = await screen.findByLabelText(/Origin Warehouse/i);
    await waitFor(() => {
      expect(warehouseSelect.value).toBe("wh-2");
    });

    // Select Medium Box preset -> auto-fills dimensions & weight
    const presetSelect = screen.getByLabelText(/Parcel Preset/i);
    fireEvent.change(presetSelect, { target: { value: "preset-2" } });

    expect(screen.getByLabelText(/Length \(cm\)/i).value).toBe("35.00");
    expect(screen.getByLabelText(/Width \(cm\)/i).value).toBe("25.00");
    expect(screen.getByLabelText(/Height \(cm\)/i).value).toBe("20.00");
    expect(screen.getByLabelText(/Weight \(kg\)/i).value).toBe("3.50");

    fillValidRecipientForm();

    fireEvent.click(screen.getByRole("button", { name: /Get Rates/i }));

    await waitFor(() => {
      const rateCall = fetchMock.mock.calls.find(([u]) => u.endsWith("/shipments/rates"));
      expect(rateCall).toBeDefined();
      const body = JSON.parse(rateCall[1].body);
      expect(body).toEqual({
        origin_warehouse_id: "wh-2",
        recipient: {
          postal_code: "98101",
          country: "US",
          city: "Seattle",
          state: "WA",
        },
        parcel: {
          weight_kg: 3.5,
          length_cm: 35,
          width_cm: 25,
          height_cm: 20,
        },
      });
    });

    // Rate cards rendered sorted by ascending rate_amount ($11.25 UPS -> $24.80 FedEx -> $39.50 DHL)
    const rateList = await screen.findByRole("radiogroup", { name: /Available carrier rates/i });
    const radios = within(rateList).getAllByRole("radio");
    expect(radios).toHaveLength(3);
    expect(radios[0]).toHaveAccessibleName(/UPS Ground/i);
    expect(radios[1]).toHaveAccessibleName(/FedEx 2Day/i);
    expect(radios[2]).toHaveAccessibleName(/DHL Express Worldwide/i);
    expect(within(rateList).getByText("$11.25")).toBeInTheDocument();
    expect(within(rateList).getByText("4 days")).toBeInTheDocument();
  });

  it("validates selected rate before booking and calls POST /shipments with book_now: true when rate selected", async () => {
    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.includes("/shipments/new-numbers")) {
        return jsonResponse({
          shipment_number: "SHP-20260410-PREVIEW1",
          tracking_number: "TRK-20260410-PREVIEW2",
        });
      }
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.includes("/recipient-addresses")) return jsonResponse(SAMPLE_RECIPIENTS);
      if (url.endsWith("/shipments/rates") && init?.method === "POST") {
        return jsonResponse(SAMPLE_QUOTES);
      }
      if (url.endsWith("/shipments") && init?.method === "POST") {
        return jsonResponse(BOOKED_SHIPMENT_DETAIL, 201);
      }
      if (url.endsWith("/shipments/shp-101/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/shipments/shp-101")) {
        return jsonResponse(BOOKED_SHIPMENT_DETAIL);
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/new"]);

    const warehouseSelect = await screen.findByLabelText(/Origin Warehouse/i);
    await waitFor(() => expect(warehouseSelect.value).toBe("wh-2"));

    fireEvent.change(screen.getByLabelText(/Parcel Preset/i), { target: { value: "preset-2" } });
    fillValidRecipientForm();

    // Clicking Book & Generate Label WITHOUT getting/selecting a rate must show validation and NOT POST /shipments
    fireEvent.click(screen.getByRole("button", { name: /Book & Generate Label/i }));

    expect(
      await screen.findByText(/select a carrier rate/i)
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([u, init]) => u.endsWith("/shipments") && init?.method === "POST")
    ).toBe(false);

    // Fetch rates, select UPS Ground, then Book & Generate Label -> Review Summary -> Confirm & Submit
    fireEvent.click(screen.getByRole("button", { name: /Get Rates/i }));
    const upsRadio = await screen.findByRole("radio", { name: /UPS Ground/i });
    fireEvent.click(upsRadio);

    fireEvent.click(screen.getByRole("button", { name: /Book & Generate Label/i }));
    const reviewDialog = await screen.findByRole("dialog", { name: /Review & Submit/i });
    fireEvent.click(within(reviewDialog).getByRole("button", { name: /Confirm & Submit/i }));

    await waitFor(() => {
      const createCall = fetchMock.mock.calls.find(
        ([u, init]) => u.endsWith("/api/v1/shipments") && init?.method === "POST"
      );
      expect(createCall).toBeDefined();
      const payload = JSON.parse(createCall[1].body);
      expect(payload).toMatchObject({
        origin_warehouse_id: "wh-2",
        book_now: true,
        carrier_code: "ups",
        service_level: "UPS Ground",
        weight_kg: 3.5,
        length_cm: 35,
        width_cm: 25,
        height_cm: 20,
      });
      expect(payload.recipient.contact_name).toBe("Alice Smith");
    });

    // Navigates to ShipmentDetailPage
    expect(await screen.findByRole("heading", { name: "SHP-2026-0101" })).toBeInTheDocument();
  });

  it("supports saved recipient address picker and Save as Draft flow, plus editing and booking an existing draft", async () => {
    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.includes("/recipient-addresses")) return jsonResponse(SAMPLE_RECIPIENTS);
      if (url.endsWith("/shipments") && init?.method === "POST") {
        return jsonResponse(DRAFT_SHIPMENT_DETAIL, 201);
      }
      if (url.endsWith("/shipments/shp-draft-202/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/shipments/shp-draft-202") && (!init?.method || init.method === "GET")) {
        return jsonResponse(DRAFT_SHIPMENT_DETAIL);
      }
      if (url.endsWith("/shipments/shp-draft-202") && init?.method === "PATCH") {
        return jsonResponse(DRAFT_SHIPMENT_DETAIL);
      }
      if (url.endsWith("/shipments/rates") && init?.method === "POST") {
        return jsonResponse(SAMPLE_QUOTES);
      }
      if (url.endsWith("/shipments/shp-draft-202/book") && init?.method === "POST") {
        return jsonResponse({ ...BOOKED_SHIPMENT_DETAIL, id: "shp-draft-202" });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/new"]);

    const warehouseSelect = await screen.findByLabelText(/Origin Warehouse/i);
    await waitFor(() => expect(warehouseSelect.value).toBe("wh-2"));

    // Pick saved recipient address
    const picker = await screen.findByLabelText(/Saved Recipient/i);
    await waitFor(() => expect(within(picker).getByText(/Alice Smith/i)).toBeInTheDocument());
    fireEvent.change(picker, { target: { value: "rec-1" } });

    expect(screen.getByLabelText(/Contact Name/i).value).toBe("Alice Smith");
    expect(screen.getByLabelText(/City/i).value).toBe("Seattle");

    fireEvent.change(screen.getByLabelText(/Parcel Preset/i), { target: { value: "preset-1" } });
    fireEvent.change(screen.getByLabelText(/Order Reference/i), { target: { value: "ORD-2020" } });
    fireEvent.click(screen.getByLabelText(/Save recipient to address book/i));

    fireEvent.click(screen.getByRole("button", { name: /Save as Draft/i }));
    const draftReviewDialog = await screen.findByRole("dialog", { name: /Review & Submit/i });
    fireEvent.click(within(draftReviewDialog).getByRole("button", { name: /Confirm & Submit/i }));

    await waitFor(() => {
      const createCall = fetchMock.mock.calls.find(
        ([u, init]) => u.endsWith("/api/v1/shipments") && init?.method === "POST"
      );
      expect(createCall).toBeDefined();
      const payload = JSON.parse(createCall[1].body);
      expect(payload.book_now).toBe(false);
      expect(payload.save_recipient).toBe(true);
      expect(payload.order_reference).toBe("ORD-2020");
    });

    // Now on detail page for draft -> click Edit Draft
    const editLink = await screen.findByRole("link", { name: /Edit Draft/i });
    fireEvent.click(editLink);

    expect(await screen.findByRole("heading", { name: /Edit Shipment/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText(/Contact Name/i).value).toBe("Alice Smith");
    });
    expect(screen.queryByLabelText(/Save recipient to address book/i)).not.toBeInTheDocument();

    // Get rates and book existing draft
    fireEvent.click(screen.getByRole("button", { name: /Get Rates/i }));
    fireEvent.click(await screen.findByRole("radio", { name: /UPS Ground/i }));
    fireEvent.click(screen.getByRole("button", { name: /Book & Generate Label/i }));
    const bookReviewDialog = await screen.findByRole("dialog", { name: /Review & Submit/i });
    fireEvent.click(within(bookReviewDialog).getByRole("button", { name: /Confirm & Submit/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/shp-draft-202",
        expect.objectContaining({ method: "PATCH" })
      );
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/shp-draft-202/book",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ carrier_code: "ups", service_level: "UPS Ground" }),
        })
      );
    });
  });

  it("renders ShipmentDetailPage timeline & dispatcher actions, handles ConfirmDialog void, advance-tracking, simulate exception, and PDF download", async () => {
    let currentShipment = structuredClone(BOOKED_SHIPMENT_DETAIL);

    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/shipments/shp-101/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/shipments/shp-101") && (!init?.method || init.method === "GET")) {
        return jsonResponse(currentShipment);
      }
      if (url.endsWith("/shipments/shp-101/label.pdf")) {
        return blobResponse("%PDF-1.4", "application/pdf", "label-SHP-2026-0101.pdf");
      }
      if (url.endsWith("/shipments/shp-101/advance-tracking") && init?.method === "POST") {
        const body = JSON.parse(init.body);
        if (body.force_exception) {
          currentShipment = {
            ...currentShipment,
            status: "exception",
            events: [
              ...currentShipment.events,
              {
                id: "evt-exc",
                shipment_id: "shp-101",
                category: "tracking",
                status: "exception",
                location: "Portland, OR",
                description: "Weather delay reported by carrier",
                actor_user_id: "user-op-1",
                occurred_at: "2026-04-11T09:00:00Z",
              },
            ],
          };
        } else {
          currentShipment = {
            ...currentShipment,
            status: "in_transit",
            events: [
              ...currentShipment.events,
              {
                id: "evt-3",
                shipment_id: "shp-101",
                category: "tracking",
                status: "in_transit",
                location: "Denver, CO",
                description: "Departed regional sorting facility",
                actor_user_id: "user-op-1",
                occurred_at: "2026-04-11T06:00:00Z",
              },
            ],
          };
        }
        return jsonResponse(currentShipment);
      }
      if (url.endsWith("/shipments/shp-101/void") && init?.method === "POST") {
        currentShipment = {
          ...currentShipment,
          status: "cancelled",
          voided_at: "2026-04-10T11:00:00Z",
          events: [
            ...currentShipment.events,
            {
              id: "evt-void",
              shipment_id: "shp-101",
              category: "audit",
              status: "cancelled",
              location: null,
              description: "Shipment voided and cancelled",
              actor_user_id: "user-op-1",
              occurred_at: "2026-04-10T11:00:00Z",
            },
          ],
        };
        return jsonResponse(currentShipment);
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const createObjectURL = vi.fn(() => "blob:mock-label-url");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderRoute(["/shipments/shp-101"]);

    expect(await screen.findByRole("heading", { name: "SHP-2026-0101" })).toBeInTheDocument();
    expect(screen.getByText("1Z999AA10123456784")).toBeInTheDocument();

    // Timeline events rendered
    expect(screen.getByText("Shipment created and booked (UPS - UPS Ground)")).toBeInTheDocument();
    expect(screen.getByText("Shipping label created. Tracking #1Z999AA10123456784")).toBeInTheDocument();
    expect(screen.getByText("Austin, TX")).toBeInTheDocument();

    // Buttons visible for dispatcher on label_created (Simulate Exception hidden until in_transit/out_for_delivery)
    expect(screen.getByRole("button", { name: /Download PDF Label/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Void Shipment/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Advance Tracking/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Clone$/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Simulate Exception/i })).not.toBeInTheDocument();

    // Download PDF Label uses authenticated fetch + createObjectURL + revokeObjectURL
    fireEvent.click(screen.getByRole("button", { name: /Download PDF Label/i }));
    await waitFor(() => {
      const pdfCall = fetchMock.mock.calls.find(([u]) => u.endsWith("/shipments/shp-101/label.pdf"));
      expect(pdfCall).toBeDefined();
      expect(pdfCall[1].headers.Authorization).toBe("Bearer test-jwt-token");
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-label-url");
      expect(clickSpy).toHaveBeenCalledTimes(1);
    });

    // Advance tracking -> transitions to in_transit and shows Simulate Exception
    fireEvent.click(screen.getByRole("button", { name: /Advance Tracking/i }));
    expect(await screen.findByText("Departed regional sorting facility")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Simulate Exception/i })).toBeInTheDocument();

    // Simulate Exception -> calls advance-tracking with force_exception: true
    fireEvent.click(screen.getByRole("button", { name: /Simulate Exception/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/shp-101/advance-tracking",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ force_exception: true }),
        })
      );
    });
    expect(await screen.findByText("Weather delay reported by carrier")).toBeInTheDocument();

    // Void Shipment flow on label_created using clean render for void confirmation
    cleanup();
    currentShipment = structuredClone(BOOKED_SHIPMENT_DETAIL);
    renderRoute(["/shipments/shp-101"]);
    fireEvent.click(await screen.findByRole("button", { name: /Void Shipment/i }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/SHP-2026-0101/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /Confirm Void/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/shp-101/void",
        expect.objectContaining({ method: "POST" })
      );
    });
    expect(await screen.findByText("Shipment voided and cancelled")).toBeInTheDocument();
  });

  it("hides mutation actions for viewer on ShipmentDetailPage while keeping Download PDF Label for booked shipments", async () => {
    const inTransitShipment = {
      ...BOOKED_SHIPMENT_DETAIL,
      status: "in_transit",
    };

    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(VIEWER_USER);
      if (url.endsWith("/shipments/shp-101/documents")) return jsonResponse([]);
      if (url.endsWith("/shipments/shp-101")) return jsonResponse(inTransitShipment);
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/shp-101"]);

    expect(await screen.findByRole("heading", { name: "SHP-2026-0101" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download PDF Label/i })).toBeInTheDocument();

    expect(screen.queryByRole("link", { name: /Edit Draft/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Clone$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Void Shipment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Advance Tracking/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Simulate Exception/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Update Status/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete Shipment/i })).not.toBeInTheDocument();
  });

  it("supports searching saved addresses, saving draft edits via PATCH, cloning from detail page, and guarding /edit from viewers", async () => {
    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.includes("/recipient-addresses")) return jsonResponse(SAMPLE_RECIPIENTS);
      if (url.endsWith("/shipments/shp-draft-202/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/shipments/shp-draft-202") && (!init?.method || init.method === "GET")) {
        return jsonResponse(DRAFT_SHIPMENT_DETAIL);
      }
      if (url.endsWith("/shipments/shp-draft-202") && init?.method === "PATCH") {
        const body = JSON.parse(init.body);
        return jsonResponse({ ...DRAFT_SHIPMENT_DETAIL, order_reference: body.order_reference });
      }
      if (url.endsWith("/shipments/shp-draft-202/clone") && init?.method === "POST") {
        return jsonResponse({
          ...DRAFT_SHIPMENT_DETAIL,
          id: "shp-cloned-303",
          shipment_number: "SHP-2026-0303",
        }, 201);
      }
      if (url.endsWith("/shipments/shp-cloned-303")) {
        return jsonResponse({
          ...DRAFT_SHIPMENT_DETAIL,
          id: "shp-cloned-303",
          shipment_number: "SHP-2026-0303",
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    // Search saved addresses on /shipments/new
    renderRoute(["/shipments/new"]);
    const searchInput = await screen.findByLabelText(/Search Saved Addresses/i);
    fireEvent.change(searchInput, { target: { value: "Seattle" } });

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u]) => u.includes("/recipient-addresses?q=Seattle"))
      ).toBe(true);
    });

    // Edit draft & save changes without booking
    cleanup();
    renderRoute(["/shipments/shp-draft-202/edit"]);
    expect(await screen.findByRole("heading", { name: /Edit Shipment/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText(/Contact Name/i).value).toBe("Alice Smith");
    });

    fireEvent.change(screen.getByLabelText(/Order Reference/i), { target: { value: "ORD-UPDATED" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Draft Changes/i }));
    const editReviewDialog = await screen.findByRole("dialog", { name: /Review & Submit/i });
    fireEvent.click(within(editReviewDialog).getByRole("button", { name: /Confirm & Submit/i }));

    await waitFor(() => {
      const patchCall = fetchMock.mock.calls.find(
        ([u, init]) => u.endsWith("/shipments/shp-draft-202") && init?.method === "PATCH"
      );
      expect(patchCall).toBeDefined();
      expect(JSON.parse(patchCall[1].body).order_reference).toBe("ORD-UPDATED");
    });

    // Clone from detail page -> navigates to cloned draft edit page
    fireEvent.click(await screen.findByRole("button", { name: /^Clone$/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/shp-draft-202/clone",
        expect.objectContaining({ method: "POST" })
      );
    });
    expect(await screen.findByText(/SHP-2026-0303/i)).toBeInTheDocument();
  });

  it("redirects viewer away from /shipments/:id/edit", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(VIEWER_USER);
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/carriers")) return jsonResponse([]);
      if (url.includes("/shipments")) {
        return jsonResponse({
          items: [],
          total: 0,
          page: 1,
          page_size: 20,
          counts_by_status: {},
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/shp-draft-202/edit"]);
    expect(await screen.findByRole("heading", { name: /^Shipments$/i })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Edit Shipment/i })).not.toBeInTheDocument();
  });

  it("resets form, parcel, origin, and rate state when navigating from /shipments/:id/edit to /shipments/new", async () => {
    const nonDefaultDraft = {
      ...DRAFT_SHIPMENT_DETAIL,
      origin_warehouse_id: "wh-1",
    };

    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.includes("/recipient-addresses")) return jsonResponse(SAMPLE_RECIPIENTS);
      if (url.endsWith("/shipments/shp-draft-202/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/shipments/shp-draft-202") && (!init?.method || init.method === "GET")) {
        return jsonResponse(nonDefaultDraft);
      }
      if (url.endsWith("/shipments/rates") && init?.method === "POST") {
        return jsonResponse(SAMPLE_QUOTES);
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/shp-draft-202/edit"]);

    expect(await screen.findByRole("heading", { name: /Edit Shipment/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText(/Contact Name/i).value).toBe("Alice Smith");
      expect(screen.getByLabelText(/Origin Warehouse/i).value).toBe("wh-1");
    });

    fireEvent.click(screen.getByRole("button", { name: /Get Rates/i }));
    expect(await screen.findByRole("radiogroup", { name: /Available carrier rates/i })).toBeInTheDocument();

    // Navigate from /shipments/:id/edit -> /shipments/new via header navigation link
    fireEvent.click(screen.getByRole("link", { name: /\+ New Shipment/i }));

    expect(await screen.findByRole("heading", { name: /Create Shipment/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText(/Origin Warehouse/i).value).toBe("wh-2");
    });
    expect(screen.getByLabelText(/Contact Name/i).value).toBe("");
    expect(screen.getByLabelText(/Order Reference/i).value).toBe("");
    expect(screen.getByLabelText(/Length \(cm\)/i).value).toBe("");
    expect(screen.getByLabelText(/Weight \(kg\)/i).value).toBe("");
    expect(screen.queryByRole("radiogroup", { name: /Available carrier rates/i })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Save recipient to address book/i)).toBeInTheDocument();
  });

  it("displays an error alert banner when fetching active warehouses fails", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.includes("/warehouses")) {
        return jsonResponse(
          { error: { code: "SERVER_ERROR", message: "Warehouse service unavailable" } },
          500
        );
      }
      if (url.includes("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.includes("/recipient-addresses")) return jsonResponse(SAMPLE_RECIPIENTS);
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/new"]);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Warehouse service unavailable/i);
    expect(screen.getByRole("button", { name: /Get Rates/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Book & Generate Label/i })).toBeDisabled();
  });

  it("discards stale POST /shipments/rates response when a rate-affecting field changes while request is in-flight", async () => {
    let resolveRates;
    const pendingRatesPromise = new Promise((resolve) => {
      resolveRates = resolve;
    });

    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.includes("/recipient-addresses")) return jsonResponse(SAMPLE_RECIPIENTS);
      if (url.endsWith("/shipments/rates") && init?.method === "POST") {
        return pendingRatesPromise;
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/new"]);

    const warehouseSelect = await screen.findByLabelText(/Origin Warehouse/i);
    await waitFor(() => expect(warehouseSelect.value).toBe("wh-2"));

    fireEvent.change(screen.getByLabelText(/Parcel Preset/i), { target: { value: "preset-2" } });
    fillValidRecipientForm();

    // Start Get Rates request and leave it in-flight
    fireEvent.click(screen.getByRole("button", { name: /Get Rates/i }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([u]) => u.endsWith("/shipments/rates"))).toBe(true);
    });

    // Edit weight_kg while POST /shipments/rates is still pending
    fireEvent.change(screen.getByLabelText(/Weight \(kg\)/i), { target: { value: "5.00" } });

    // Now resolve the stale rate request
    resolveRates({
      ok: true,
      status: 200,
      json: async () => SAMPLE_QUOTES,
    });

    // Flush microtasks and ensure stale quotes do NOT render
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Get Rates/i })).toBeEnabled();
    });
    expect(screen.queryByRole("radiogroup", { name: /Available carrier rates/i })).not.toBeInTheDocument();
  });

  it("disables inputs and action buttons while GET /shipments/:id is pending in edit mode", async () => {
    let resolveDraft;
    const pendingDraftPromise = new Promise((resolve) => {
      resolveDraft = resolve;
    });

    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.includes("/recipient-addresses")) return jsonResponse(SAMPLE_RECIPIENTS);
      if (url.endsWith("/shipments/shp-draft-202/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/shipments/shp-draft-202") && (!init?.method || init.method === "GET")) {
        return pendingDraftPromise;
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/shp-draft-202/edit"]);

    expect(await screen.findByRole("heading", { name: /Edit Shipment/i })).toBeInTheDocument();

    // While GET /shipments/shp-draft-202 is pending, form inputs and submit buttons are disabled
    expect(screen.getByLabelText(/Origin Warehouse/i)).toBeDisabled();
    expect(screen.getByLabelText(/Contact Name/i)).toBeDisabled();
    expect(screen.getByLabelText(/Weight \(kg\)/i)).toBeDisabled();
    expect(screen.getByRole("button", { name: /Get Rates/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Book & Generate Label/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Save Draft Changes/i })).toBeDisabled();

    // Resolve draft load -> form populates and controls become enabled
    resolveDraft({
      ok: true,
      status: 200,
      json: async () => DRAFT_SHIPMENT_DETAIL,
    });

    await waitFor(() => {
      expect(screen.getByLabelText(/Contact Name/i).value).toBe("Alice Smith");
      expect(screen.getByLabelText(/Contact Name/i)).toBeEnabled();
    });
    expect(screen.getByRole("button", { name: /Get Rates/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Save Draft Changes/i })).toBeEnabled();
  });

  it("shows Advance Tracking & Simulate Exception for DRIVER on ShipmentDetailPage while hiding Edit Draft, Clone, Void Shipment, and + New Shipment", async () => {
    let currentShipment = structuredClone(BOOKED_SHIPMENT_DETAIL);

    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DRIVER_USER);
      if (url.endsWith("/shipments/shp-101/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/shipments/shp-101") && (!init?.method || init.method === "GET")) {
        return jsonResponse(currentShipment);
      }
      if (url.endsWith("/shipments/shp-101/advance-tracking") && init?.method === "POST") {
        const body = JSON.parse(init.body);
        if (body.force_exception) {
          currentShipment = {
            ...currentShipment,
            status: "exception",
            events: [
              ...currentShipment.events,
              {
                id: "evt-driver-exc",
                shipment_id: "shp-101",
                category: "tracking",
                status: "exception",
                location: "Portland, OR",
                description: "Weather delay reported by carrier",
                actor_user_id: "user-driver-1",
                occurred_at: "2026-04-11T09:00:00Z",
              },
            ],
          };
        } else {
          currentShipment = {
            ...currentShipment,
            status: "in_transit",
            events: [
              ...currentShipment.events,
              {
                id: "evt-driver-3",
                shipment_id: "shp-101",
                category: "tracking",
                status: "in_transit",
                location: "Denver, CO",
                description: "Departed regional sorting facility",
                actor_user_id: "user-driver-1",
                occurred_at: "2026-04-11T06:00:00Z",
              },
            ],
          };
        }
        return jsonResponse(currentShipment);
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/shp-101"]);

    expect(await screen.findByRole("heading", { name: "SHP-2026-0101" })).toBeInTheDocument();

    // DRIVER sees Advance Tracking & Download PDF Label, but NOT + New Shipment, Edit Draft, Clone, or Void Shipment
    expect(screen.getByRole("button", { name: /Download PDF Label/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Advance Tracking/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /\+ New Shipment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Edit Draft/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Clone$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Void Shipment/i })).not.toBeInTheDocument();

    // Advance tracking -> transitions to in_transit and shows Simulate Exception for DRIVER
    fireEvent.click(screen.getByRole("button", { name: /Advance Tracking/i }));
    expect(await screen.findByText("Departed regional sorting facility")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Simulate Exception/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Simulate Exception/i }));
    expect(await screen.findByText("Weather delay reported by carrier")).toBeInTheDocument();
  });

  it("redirects DRIVER away from /shipments/new and /shipments/:id/edit to /shipments", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DRIVER_USER);
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/carriers")) return jsonResponse([]);
      if (url.includes("/shipments")) {
        return jsonResponse({
          items: [],
          total: 0,
          page: 1,
          page_size: 20,
          counts_by_status: {},
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/new"]);

    expect(await screen.findByRole("heading", { name: /^Shipments$/i })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Create Shipment/i })).not.toBeInTheDocument();

    cleanup();
    renderRoute(["/shipments/shp-draft-202/edit"]);
    expect(await screen.findByRole("heading", { name: /^Shipments$/i })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Edit Shipment/i })).not.toBeInTheDocument();
  });

  it("hides Edit Draft, Clone, Void Shipment, and Advance Tracking for DRIVER on a draft shipment and shows Access Denied fallback when ShipmentCreatePage is rendered directly", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DRIVER_USER);
      if (url.endsWith("/shipments/shp-draft-202/documents")) return jsonResponse([]);
      if (url.endsWith("/shipments/shp-draft-202")) return jsonResponse(DRAFT_SHIPMENT_DETAIL);
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/shp-draft-202"]);

    expect(await screen.findByRole("heading", { name: "SHP-2026-0202" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Edit Draft/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Clone$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Void Shipment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Advance Tracking/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Download PDF Label/i })).not.toBeInTheDocument();

    cleanup();
    render(
      <MemoryRouter initialEntries={["/shipments/new"]}>
        <ToastProvider>
          <AuthProvider>
            <ShipmentCreatePage />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    );

    expect(await screen.findByRole("heading", { name: /Access Denied/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to Shipments/i })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining("/warehouses"), expect.anything());
  });

  it("fetches /shipments/new-numbers, updates live volumetric weight and charges, validates delivery_date >= shipment_date, and confirms via Review Summary", async () => {
    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/shipments/new-numbers")) {
        return jsonResponse({
          shipment_number: "SHP-20260410-NEXT99",
          tracking_number: "TRK-20260410-NEXT88",
        });
      }
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.includes("/recipient-addresses")) return jsonResponse(SAMPLE_RECIPIENTS);
      if (url.endsWith("/shipments/rates") && init?.method === "POST") {
        return jsonResponse(SAMPLE_QUOTES);
      }
      if (url.endsWith("/shipments") && init?.method === "POST") {
        return jsonResponse(BOOKED_SHIPMENT_DETAIL, 201);
      }
      if (url.endsWith("/shipments/shp-101/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/shipments/shp-101")) {
        return jsonResponse(BOOKED_SHIPMENT_DETAIL);
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/new"]);

    expect(await screen.findByText(/Next #: SHP-20260410-NEXT99/i)).toBeInTheDocument();

    const warehouseSelect = await screen.findByLabelText(/Origin Warehouse/i);
    await waitFor(() => expect(warehouseSelect.value).toBe("wh-2"));

    // Classification, packages, driver, dates, charges
    fireEvent.change(screen.getByLabelText(/Shipment Type/i), { target: { value: "FREIGHT" } });
    fireEvent.change(screen.getByLabelText(/Transport Mode/i), { target: { value: "AIR" } });
    fireEvent.change(screen.getByLabelText(/Priority/i), { target: { value: "EXPRESS" } });
    fireEvent.change(screen.getByLabelText(/Packages Count/i), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(/Driver Name/i), { target: { value: "Marcus Vance" } });
    fireEvent.change(screen.getByLabelText(/Driver Phone/i), { target: { value: "+1-555-0199" } });

    // Medium box: 35 * 25 * 20 / 5000 = 3.5 kg per package * 2 packages = 7.00 kg volumetric weight
    fireEvent.change(screen.getByLabelText(/Parcel Preset/i), { target: { value: "preset-2" } });
    expect(screen.getByTestId("live-volumetric-weight")).toHaveTextContent("7.00 kg");

    // Live charge calculation: base 25 + fuel 4.50 + insurance 2.50 = 32.00 subtotal; + tax 3.20 = 35.20 total
    fireEvent.change(screen.getByLabelText(/Base Charge/i), { target: { value: "25.00" } });
    fireEvent.change(screen.getByLabelText(/Fuel Surcharge/i), { target: { value: "4.50" } });
    fireEvent.change(screen.getByLabelText(/Insurance Fee/i), { target: { value: "2.50" } });
    fireEvent.change(screen.getByLabelText(/Tax Amount/i), { target: { value: "3.20" } });
    expect(screen.getByTestId("live-subtotal-charges")).toHaveTextContent("$32.00");
    expect(screen.getByTestId("live-total-charges")).toHaveTextContent("$35.20");

    fillValidRecipientForm();

    // Invalid date range: delivery_date < shipment_date
    fireEvent.change(screen.getByLabelText(/Shipment Date/i), { target: { value: "2026-04-15" } });
    fireEvent.change(screen.getByLabelText(/Delivery Date/i), { target: { value: "2026-04-10" } });
    fireEvent.click(screen.getByRole("button", { name: /Save as Draft/i }));

    expect(
      await screen.findByText(/Delivery date must be on or after shipment date/i)
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /Review & Submit/i })).not.toBeInTheDocument();

    // Fix date order, get rates, select UPS Ground, open Review Summary, verify summary, and confirm
    fireEvent.change(screen.getByLabelText(/Delivery Date/i), { target: { value: "2026-04-18" } });
    fireEvent.click(screen.getByRole("button", { name: /Get Rates/i }));
    fireEvent.click(await screen.findByRole("radio", { name: /UPS Ground/i }));
    fireEvent.click(screen.getByRole("button", { name: /Book & Generate Label/i }));

    const dialog = await screen.findByRole("dialog", { name: /Review & Submit/i });
    expect(within(dialog).getByText(/Main Fulfillment Center/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/Alice Smith/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/7\.00 kg/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/\$35\.20/)).toBeInTheDocument();
    expect(within(dialog).getByText(/UPS Ground/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: /Confirm & Submit/i }));

    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find(
        ([u, init]) => u.endsWith("/api/v1/shipments") && init?.method === "POST"
      );
      expect(postCall).toBeDefined();
      const body = JSON.parse(postCall[1].body);
      expect(body).toMatchObject({
        shipment_type: "FREIGHT",
        mode: "AIR",
        priority: "EXPRESS",
        packages_count: 2,
        driver_name: "Marcus Vance",
        driver_phone: "+1-555-0199",
        shipment_date: "2026-04-15",
        delivery_date: "2026-04-18",
        base_charge: 25,
        fuel_surcharge: 4.5,
        insurance_fee: 2.5,
        tax_amount: 3.2,
      });
    });
  });

  it("restores and clears sp_shipment_create_draft in localStorage on /shipments/new and never touches it on /shipments/:id/edit", async () => {
    localStorage.setItem(
      "sp_shipment_create_draft",
      JSON.stringify({
        originWarehouseId: "wh-1",
        orderReference: "ORD-LOCAL-77",
        recipient: {
          ...BOOKED_SHIPMENT_DETAIL.recipient_snapshot,
          contact_name: "Draft Local Person",
        },
        parcel: {
          length_cm: "40",
          width_cm: "20",
          height_cm: "10",
          weight_kg: "4.0",
        },
        shipmentType: "LTL",
        mode: "RAIL",
        priority: "URGENT",
        packagesCount: "3",
        driverName: "Local Driver",
        driverPhone: "+1-555-9999",
        shipmentDate: "2026-05-01",
        deliveryDate: "2026-05-05",
        baseCharge: "10.00",
        fuelSurcharge: "2.00",
        insuranceFee: "1.00",
        taxAmount: "1.30",
      })
    );

    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/shipments/new-numbers")) {
        return jsonResponse({ shipment_number: "SHP-NEW-1", tracking_number: "TRK-NEW-1" });
      }
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.includes("/recipient-addresses")) return jsonResponse(SAMPLE_RECIPIENTS);
      if (url.endsWith("/shipments/shp-draft-202/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/shipments/shp-draft-202") && (!init?.method || init.method === "GET")) {
        return jsonResponse(DRAFT_SHIPMENT_DETAIL);
      }
      if (url.endsWith("/shipments") && init?.method === "POST") {
        return jsonResponse(DRAFT_SHIPMENT_DETAIL, 201);
      }
      if (url.endsWith("/shipments/shp-draft-202/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/shipments/shp-draft-202")) {
        return jsonResponse(DRAFT_SHIPMENT_DETAIL);
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    // 1) In edit mode, sp_shipment_create_draft is NEVER read or overwritten
    const getItemSpy = vi.spyOn(Storage.prototype, "getItem");
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    renderRoute(["/shipments/shp-draft-202/edit"]);
    expect(await screen.findByRole("heading", { name: /Edit Shipment/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText(/Contact Name/i).value).toBe("Alice Smith");
    });
    expect(screen.queryByText(/Restored saved local draft/i)).not.toBeInTheDocument();
    expect(getItemSpy).not.toHaveBeenCalledWith("sp_shipment_create_draft");
    expect(setItemSpy).not.toHaveBeenCalledWith("sp_shipment_create_draft", expect.anything());

    // 2) On /shipments/new, sp_shipment_create_draft is restored and banner is displayed
    cleanup();
    renderRoute(["/shipments/new"]);
    expect(await screen.findByText(/Restored saved local draft/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Contact Name/i).value).toBe("Draft Local Person");
    expect(screen.getByLabelText(/Order Reference/i).value).toBe("ORD-LOCAL-77");
    expect(screen.getByLabelText(/Origin Warehouse/i).value).toBe("wh-1");
    expect(screen.getByLabelText(/Shipment Type/i).value).toBe("LTL");

    // Auto-save updates localStorage on edit
    fireEvent.change(screen.getByLabelText(/Order Reference/i), { target: { value: "ORD-LOCAL-88" } });
    await waitFor(() => {
      const saved = JSON.parse(localStorage.getItem("sp_shipment_create_draft"));
      expect(saved.orderReference).toBe("ORD-LOCAL-88");
    });

    // Submitting successfully clears sp_shipment_create_draft
    fireEvent.click(screen.getByRole("button", { name: /Save as Draft/i }));
    const reviewDialog = await screen.findByRole("dialog", { name: /Review & Submit/i });
    fireEvent.click(within(reviewDialog).getByRole("button", { name: /Confirm & Submit/i }));

    await waitFor(() => {
      expect(localStorage.getItem("sp_shipment_create_draft")).toBeNull();
    });

    // 3) Clicking Discard Local Draft removes sp_shipment_create_draft and resets form
    cleanup();
    localStorage.setItem(
      "sp_shipment_create_draft",
      JSON.stringify({
        orderReference: "ORD-DISCARD-ME",
        recipient: { contact_name: "Discard Person" },
      })
    );
    renderRoute(["/shipments/new"]);
    expect(await screen.findByText(/Restored saved local draft/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Order Reference/i).value).toBe("ORD-DISCARD-ME");

    fireEvent.click(screen.getByRole("button", { name: /Discard Local Draft/i }));
    expect(screen.queryByText(/Restored saved local draft/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Order Reference/i).value).toBe("");
    expect(localStorage.getItem("sp_shipment_create_draft")).toBeNull();
  });

  it("displays enhanced fields on ShipmentDetailPage, gates Delete by shipments:delete, and updates status via PATCH /shipments/{id}/status for DRIVER/DISPATCHER", async () => {
    let currentShipment = structuredClone(BOOKED_SHIPMENT_DETAIL);

    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DRIVER_USER);
      if (url.endsWith("/shipments/shp-101/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/shipments/shp-101") && (!init?.method || init.method === "GET")) {
        return jsonResponse(currentShipment);
      }
      if (url.endsWith("/shipments/shp-101/status") && init?.method === "PATCH") {
        const body = JSON.parse(init.body);
        currentShipment = {
          ...currentShipment,
          status: body.status,
          events: [
            ...currentShipment.events,
            {
              id: "evt-status-1",
              shipment_id: "shp-101",
              category: "tracking",
              status: body.status,
              location: body.location || null,
              description: `Status updated to ${body.status}`,
              actor_user_id: "user-driver-1",
              occurred_at: "2026-04-11T08:00:00Z",
            },
          ],
        };
        return jsonResponse(currentShipment);
      }
      if (url.endsWith("/shipments/shp-101") && init?.method === "DELETE") {
        return Promise.resolve({ ok: true, status: 204, json: async () => null });
      }
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/carriers")) return jsonResponse([]);
      if (url.includes("/shipments")) {
        return jsonResponse({
          items: [],
          total: 0,
          page: 1,
          page_size: 20,
          counts_by_status: {},
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    // 1) DRIVER sees enhanced fields and Update Status, but NOT Delete
    renderRoute(["/shipments/shp-101"]);

    expect(await screen.findByRole("heading", { name: "SHP-2026-0101" })).toBeInTheDocument();
    expect(screen.getByText("FREIGHT")).toBeInTheDocument();
    expect(screen.getByText("AIR")).toBeInTheDocument();
    expect(screen.getByText("EXPRESS")).toBeInTheDocument();
    expect(screen.getByText(/7\.00 kg/i)).toBeInTheDocument();
    expect(screen.getByText(/Marcus Vance/i)).toBeInTheDocument();
    expect(screen.getByText(/\$32\.00/)).toBeInTheDocument();
    expect(screen.getByText(/\$35\.20/)).toBeInTheDocument();

    expect(screen.queryByRole("button", { name: /Delete Shipment/i })).not.toBeInTheDocument();

    const statusSelect = screen.getByLabelText(/Next Status/i);
    expect(within(statusSelect).getByRole("option", { name: /Picked Up/i })).toBeInTheDocument();
    expect(within(statusSelect).getByRole("option", { name: /Cancelled/i })).toBeInTheDocument();

    fireEvent.change(statusSelect, { target: { value: "picked_up" } });
    fireEvent.click(screen.getByRole("button", { name: /Update Status/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/shp-101/status",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ status: "picked_up" }),
        })
      );
    });
    expect(await screen.findByText("Status updated to picked_up")).toBeInTheDocument();

    // 2) MANAGER sees Delete Shipment, confirms dialog, deletes, and navigates to /shipments
    cleanup();
    currentShipment = structuredClone(BOOKED_SHIPMENT_DETAIL);
    fetchMock.mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(MANAGER_USER);
      if (url.endsWith("/shipments/shp-101/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/shipments/shp-101") && (!init?.method || init.method === "GET")) {
        return jsonResponse(currentShipment);
      }
      if (url.endsWith("/shipments/shp-101") && init?.method === "DELETE") {
        return Promise.resolve({ ok: true, status: 204, json: async () => null });
      }
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/carriers")) return jsonResponse([]);
      if (url.includes("/shipments")) {
        return jsonResponse({
          items: [],
          total: 0,
          page: 1,
          page_size: 20,
          counts_by_status: {},
        });
      }
      return jsonResponse({}, 404);
    });

    renderRoute(["/shipments/shp-101"]);
    fireEvent.click(await screen.findByRole("button", { name: /Delete Shipment/i }));

    const deleteDialog = await screen.findByRole("dialog");
    expect(within(deleteDialog).getByText(/SHP-2026-0101/i)).toBeInTheDocument();
    fireEvent.click(within(deleteDialog).getByRole("button", { name: /Confirm Delete/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/shp-101",
        expect.objectContaining({ method: "DELETE" })
      );
    });
    expect(await screen.findByRole("heading", { name: /^Shipments$/i })).toBeInTheDocument();
  });

  it("queues supporting documents in create flow without persisting to localStorage, lists them in Review Summary, and uploads sequentially after save", async () => {
    const uploadedOrder = [];
    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.includes("/recipient-addresses")) return jsonResponse(SAMPLE_RECIPIENTS);
      if (url.endsWith("/shipments") && init?.method === "POST") {
        return jsonResponse(DRAFT_SHIPMENT_DETAIL, 201);
      }
      if (url.endsWith("/shipments/shp-draft-202/documents") && init?.method === "POST") {
        const file = init.body.get("file");
        const docType = init.body.get("document_type");
        uploadedOrder.push({ name: file.name, documentType: docType });
        return jsonResponse(
          {
            id: `doc-${uploadedOrder.length}`,
            shipment_id: "shp-draft-202",
            document_type: docType,
            file_name: file.name,
            content_type: file.type,
            size_bytes: file.size,
            uploaded_by: "user-disp-1",
            created_at: "2026-04-10T10:15:00Z",
          },
          201
        );
      }
      if (url.endsWith("/shipments/shp-draft-202/documents")) return jsonResponse([]);
      if (url.endsWith("/shipments/shp-draft-202")) return jsonResponse(DRAFT_SHIPMENT_DETAIL);
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/new"]);

    const warehouseSelect = await screen.findByLabelText(/Origin Warehouse/i);
    await waitFor(() => expect(warehouseSelect.value).toBe("wh-2"));

    fireEvent.change(screen.getByLabelText(/Parcel Preset/i), { target: { value: "preset-1" } });
    fillValidRecipientForm();

    const docTypeSelect = screen.getByLabelText(/Supporting Document Type/i);
    const docFileInput = screen.getByLabelText(/Supporting Document File/i);

    const invoiceFile = new File(["%PDF-1.4"], "commercial-inv.pdf", { type: "application/pdf" });
    fireEvent.change(docTypeSelect, { target: { value: "COMMERCIAL_INVOICE" } });
    fireEvent.change(docFileInput, { target: { files: [invoiceFile] } });

    const packingFile = new File(["item,qty\nbox,1"], "packing.csv", { type: "text/csv" });
    fireEvent.change(docTypeSelect, { target: { value: "PACKING_LIST" } });
    fireEvent.change(docFileInput, { target: { files: [packingFile] } });

    expect(screen.getByText("commercial-inv.pdf")).toBeInTheDocument();
    expect(screen.getByText("packing.csv")).toBeInTheDocument();

    // Verify queued documents are NOT stored in localStorage draft
    const rawDraft = localStorage.getItem("sp_shipment_create_draft");
    if (rawDraft) {
      expect(rawDraft).not.toContain("commercial-inv.pdf");
      expect(rawDraft).not.toContain("queuedDocuments");
    }

    fireEvent.click(screen.getByRole("button", { name: /Save as Draft/i }));
    const reviewDialog = await screen.findByRole("dialog", { name: /Review & Submit/i });
    expect(within(reviewDialog).getByText(/commercial-inv\.pdf/i)).toBeInTheDocument();
    expect(within(reviewDialog).getByText(/packing\.csv/i)).toBeInTheDocument();

    fireEvent.click(within(reviewDialog).getByRole("button", { name: /Confirm & Submit/i }));

    await waitFor(() => {
      expect(uploadedOrder).toEqual([
        { name: "commercial-inv.pdf", documentType: "COMMERCIAL_INVOICE" },
        { name: "packing.csv", documentType: "PACKING_LIST" },
      ]);
    });
    expect(await screen.findByRole("heading", { name: "SHP-2026-0202" })).toBeInTheDocument();
  });

  it("shows partial failure toast naming failed files and still navigates when a queued upload fails in edit/create flow", async () => {
    let booked = false;
    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.includes("/warehouses")) return jsonResponse(SAMPLE_WAREHOUSES);
      if (url.includes("/parcel-presets")) return jsonResponse(SAMPLE_PRESETS);
      if (url.includes("/recipient-addresses")) return jsonResponse(SAMPLE_RECIPIENTS);
      if (url.endsWith("/shipments/shp-draft-202") && (!init?.method || init.method === "GET")) {
        return jsonResponse(
          booked ? { ...BOOKED_SHIPMENT_DETAIL, id: "shp-draft-202" } : DRAFT_SHIPMENT_DETAIL
        );
      }
      if (url.endsWith("/shipments/shp-draft-202") && init?.method === "PATCH") {
        return jsonResponse(DRAFT_SHIPMENT_DETAIL);
      }
      if (url.endsWith("/shipments/rates") && init?.method === "POST") {
        return jsonResponse(SAMPLE_QUOTES);
      }
      if (url.endsWith("/shipments/shp-draft-202/book") && init?.method === "POST") {
        booked = true;
        return jsonResponse({ ...BOOKED_SHIPMENT_DETAIL, id: "shp-draft-202" });
      }
      if (url.endsWith("/shipments/shp-draft-202/documents") && init?.method === "POST") {
        const file = init.body.get("file");
        if (file.name === "bad-upload.pdf") {
          return jsonResponse({ error: { code: "STORAGE_ERROR", message: "Disk full" } }, 500);
        }
        return jsonResponse(
          {
            id: "doc-ok-1",
            shipment_id: "shp-draft-202",
            document_type: "CUSTOMS",
            file_name: file.name,
            content_type: file.type,
            size_bytes: file.size,
            uploaded_by: "user-disp-1",
            created_at: "2026-04-10T10:15:00Z",
          },
          201
        );
      }
      if (url.endsWith("/shipments/shp-draft-202/documents")) return jsonResponse([]);
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderRoute(["/shipments/shp-draft-202/edit"]);
    expect(await screen.findByRole("heading", { name: /Edit Shipment/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText(/Contact Name/i).value).toBe("Alice Smith");
    });

    const docTypeSelect = screen.getByLabelText(/Supporting Document Type/i);
    const docFileInput = screen.getByLabelText(/Supporting Document File/i);

    const failFile = new File(["%PDF-1.4"], "bad-upload.pdf", { type: "application/pdf" });
    fireEvent.change(docTypeSelect, { target: { value: "CUSTOMS" } });
    fireEvent.change(docFileInput, { target: { files: [failFile] } });

    const okFile = new File(["%PDF-1.4"], "good-customs.pdf", { type: "application/pdf" });
    fireEvent.change(docFileInput, { target: { files: [okFile] } });

    fireEvent.click(screen.getByRole("button", { name: /Get Rates/i }));
    fireEvent.click(await screen.findByRole("radio", { name: /UPS Ground/i }));
    fireEvent.click(screen.getByRole("button", { name: /Book & Generate Label/i }));

    const reviewDialog = await screen.findByRole("dialog", { name: /Review & Submit/i });
    expect(within(reviewDialog).getByText(/bad-upload\.pdf/i)).toBeInTheDocument();
    fireEvent.click(within(reviewDialog).getByRole("button", { name: /Confirm & Submit/i }));

    // Navigates to detail page AND shows toast naming failed file
    expect(await screen.findByRole("heading", { name: "SHP-2026-0101" })).toBeInTheDocument();
    expect(await screen.findByText(/bad-upload\.pdf/i)).toBeInTheDocument();
  });
});
