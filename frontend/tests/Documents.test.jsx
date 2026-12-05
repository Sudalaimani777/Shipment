import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../src/App";
import { AuthProvider } from "../src/auth/AuthContext";
import { DocumentsPanel } from "../src/components/DocumentsPanel";
import { ToastProvider } from "../src/components/ToastProvider";
import {
  ALLOWED_DOCUMENT_TYPES,
  DOCUMENT_TYPES,
  MAX_DOCUMENT_BYTES,
  formatBytes,
  validateDocumentFile,
} from "../src/utils/documents";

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

const DELETE_ONLY_USER = {
  id: "user-mgr-del",
  email: "delmgr@shipmentportal.local",
  full_name: "Delete Manager",
  role: "MANAGER",
  permissions: ["shipments:read", "shipments:delete"],
  is_active: true,
};

const SAMPLE_DOCUMENTS = [
  {
    id: "doc-1",
    shipment_id: "shp-101",
    document_type: "COMMERCIAL_INVOICE",
    file_name: "invoice-101.pdf",
    content_type: "application/pdf",
    size_bytes: 2048,
    uploaded_by: "user-disp-1",
    created_at: "2026-04-10T10:15:00Z",
  },
  {
    id: "doc-2",
    shipment_id: "shp-101",
    document_type: "PACKING_LIST",
    file_name: "packing-list.csv",
    content_type: "text/csv",
    size_bytes: 512,
    uploaded_by: "user-disp-1",
    created_at: "2026-04-10T10:20:00Z",
  },
];

const SAMPLE_SHIPMENT = {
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
    city: "Austin",
    state: "TX",
    postal_code: "78701",
    country: "US",
  },
  recipient_snapshot: {
    label: "Seattle Receiving",
    contact_name: "Alice Smith",
    phone: "+1-206-555-0144",
    address_line1: "450 Pine St",
    city: "Seattle",
    state: "WA",
    postal_code: "98101",
    country: "US",
  },
  weight_kg: "3.50",
  length_cm: "35.00",
  width_cm: "25.00",
  height_cm: "20.00",
  carrier_code: "ups",
  service_level: "UPS Ground",
  rate_amount: "11.25",
  currency: "USD",
  tracking_number: "1Z999AA10123456784",
  created_at: "2026-04-10T10:00:00Z",
  events: [],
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

function renderDocumentsPanel(shipmentId = "shp-101") {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <AuthProvider>
          <DocumentsPanel shipmentId={shipmentId} />
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>
  );
}

describe("documents utilities", () => {
  it("exports expected constants and formats byte sizes cleanly", () => {
    expect(MAX_DOCUMENT_BYTES).toBe(10 * 1024 * 1024);
    expect(DOCUMENT_TYPES.map((item) => item.value)).toEqual([
      "COMMERCIAL_INVOICE",
      "PACKING_LIST",
      "BOL",
      "CUSTOMS",
      "OTHER",
    ]);
    expect(ALLOWED_DOCUMENT_TYPES).toEqual(
      expect.arrayContaining([
        "application/pdf",
        "image/png",
        "image/jpeg",
        "text/plain",
        "text/csv",
      ])
    );

    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2.0 MB");
  });

  it("validates file presence, non-empty size, <= 10 MB limit, and allowed MIME types", () => {
    const validPdf = new File(["%PDF-1.4"], "invoice.pdf", { type: "application/pdf" });
    expect(validateDocumentFile(validPdf)).toBeNull();

    const emptyFile = new File([], "empty.pdf", { type: "application/pdf" });
    expect(validateDocumentFile(emptyFile)).toMatch(/empty/i);

    const oversized = new File(["x"], "huge.pdf", { type: "application/pdf" });
    Object.defineProperty(oversized, "size", { value: MAX_DOCUMENT_BYTES + 1 });
    expect(validateDocumentFile(oversized)).toMatch(/10 MB/i);

    const unsupported = new File(["MZ"], "malware.exe", { type: "application/x-msdownload" });
    expect(validateDocumentFile(unsupported)).toMatch(/unsupported/i);

    expect(validateDocumentFile(null)).toMatch(/select a file/i);
  });
});

describe("DocumentsPanel & ShipmentDetailPage integration", () => {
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

  it("renders empty state when shipment has no documents", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/shipments/shp-101/documents")) return jsonResponse([]);
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderDocumentsPanel("shp-101");

    expect(await screen.findByText("No documents attached yet.")).toBeInTheDocument();
  });

  it("validates client-side before upload, uploads FormData, downloads with blob cleanup, and deletes via ConfirmDialog", async () => {
    let docs = [...SAMPLE_DOCUMENTS];

    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/shipments/shp-101/documents") && (!init?.method || init.method === "GET")) {
        return jsonResponse(docs);
      }
      if (url.endsWith("/shipments/shp-101/documents") && init?.method === "POST") {
        const uploaded = {
          id: "doc-3",
          shipment_id: "shp-101",
          document_type: "BOL",
          file_name: "bol-signed.pdf",
          content_type: "application/pdf",
          size_bytes: 4096,
          uploaded_by: "user-disp-1",
          created_at: "2026-04-10T11:00:00Z",
        };
        docs = [...docs, uploaded];
        return jsonResponse(uploaded, 201);
      }
      if (url.endsWith("/shipments/shp-101/documents/doc-1/download")) {
        return blobResponse("%PDF-1.4", "application/pdf", "invoice-101.pdf");
      }
      if (url.endsWith("/shipments/shp-101/documents/doc-2") && init?.method === "DELETE") {
        docs = docs.filter((d) => d.id !== "doc-2");
        return Promise.resolve({ ok: true, status: 204, json: async () => null });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const createObjectURL = vi.fn(() => "blob:mock-doc-url");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderDocumentsPanel("shp-101");

    expect(await screen.findByText("invoice-101.pdf")).toBeInTheDocument();
    expect(screen.getByText("2.0 KB")).toBeInTheDocument();
    expect(screen.getByText("packing-list.csv")).toBeInTheDocument();
    expect(screen.getByText("512 B")).toBeInTheDocument();

    // Reject oversized file client-side without calling POST
    const fileInput = screen.getByLabelText(/Attach File/i);
    const oversizedFile = new File(["big"], "huge.pdf", { type: "application/pdf" });
    Object.defineProperty(oversizedFile, "size", { value: MAX_DOCUMENT_BYTES + 10 });
    fireEvent.change(fileInput, { target: { files: [oversizedFile] } });
    fireEvent.click(screen.getByRole("button", { name: /^Upload$/i }));

    expect(await screen.findByText(/File exceeds the 10 MB maximum size limit/i)).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([u, init]) => u.endsWith("/shipments/shp-101/documents") && init?.method === "POST"
      )
    ).toBe(false);

    // Valid upload submits FormData with file and document_type
    fireEvent.change(screen.getByLabelText(/Document Type/i), { target: { value: "BOL" } });
    const validFile = new File(["%PDF-1.4"], "bol-signed.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    fireEvent.click(screen.getByRole("button", { name: /^Upload$/i }));

    await waitFor(() => {
      const uploadCall = fetchMock.mock.calls.find(
        ([u, init]) => u.endsWith("/shipments/shp-101/documents") && init?.method === "POST"
      );
      expect(uploadCall).toBeDefined();
      expect(uploadCall[1].body).toBeInstanceOf(FormData);
      expect(uploadCall[1].body.get("document_type")).toBe("BOL");
      expect(uploadCall[1].body.get("file")).toBe(validFile);
    });
    expect(await screen.findByText("bol-signed.pdf")).toBeInTheDocument();

    // Download doc-1
    const invoiceRow = screen.getByText("invoice-101.pdf").closest("tr");
    fireEvent.click(within(invoiceRow).getByRole("button", { name: /Download/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/shp-101/documents/doc-1/download",
        expect.objectContaining({
          headers: expect.objectContaining({ Authorization: "Bearer test-jwt-token" }),
        })
      );
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-doc-url");
      expect(clickSpy).toHaveBeenCalledTimes(1);
    });

    // Delete doc-2 via ConfirmDialog
    const packingRow = screen.getByText("packing-list.csv").closest("tr");
    fireEvent.click(within(packingRow).getByRole("button", { name: /Delete/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/packing-list\.csv/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /Confirm Delete/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shipments/shp-101/documents/doc-2",
        expect.objectContaining({ method: "DELETE" })
      );
    });
    await waitFor(() => {
      expect(screen.queryByText("packing-list.csv")).not.toBeInTheDocument();
    });
  });

  it("gates upload by documents:write and delete by documents:write or shipments:delete", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(VIEWER_USER);
      if (url.endsWith("/shipments/shp-101/documents")) return jsonResponse(SAMPLE_DOCUMENTS);
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    // Viewer: sees Download only, no Upload form, no Delete button
    renderDocumentsPanel("shp-101");
    expect(await screen.findByText("invoice-101.pdf")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Download/i })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^Upload$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete/i })).not.toBeInTheDocument();

    // User with shipments:delete (without documents:write): sees Delete & Download, no Upload
    cleanup();
    fetchMock.mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DELETE_ONLY_USER);
      if (url.endsWith("/shipments/shp-101/documents")) return jsonResponse(SAMPLE_DOCUMENTS);
      return jsonResponse({}, 404);
    });
    renderDocumentsPanel("shp-101");
    expect(await screen.findByText("invoice-101.pdf")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Delete/i })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^Upload$/i })).not.toBeInTheDocument();
  });

  it("renders DocumentsPanel inside ShipmentDetailPage", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (url.endsWith("/auth/me")) return jsonResponse(DISPATCHER_USER);
      if (url.endsWith("/shipments/shp-101")) return jsonResponse(SAMPLE_SHIPMENT);
      if (url.endsWith("/shipments/shp-101/documents")) return jsonResponse(SAMPLE_DOCUMENTS);
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter initialEntries={["/shipments/shp-101"]}>
        <ToastProvider>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    );

    expect(await screen.findByRole("heading", { name: "SHP-2026-0101" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: /^Documents$/i })).toBeInTheDocument();
    expect(await screen.findByText("invoice-101.pdf")).toBeInTheDocument();
  });
});
