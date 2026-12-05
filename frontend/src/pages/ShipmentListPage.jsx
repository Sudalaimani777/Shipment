import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { apiFetch } from "../api/client";
import { RoleGuard } from "../auth/RoleGuard";
import { CarrierBadge } from "../components/CarrierBadge";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Pagination } from "../components/Pagination";
import { StatusBadge } from "../components/StatusBadge";
import { useToast } from "../components/ToastProvider";

const STATUS_TABS = [
  { key: "", label: "All" },
  { key: "draft", label: "Draft" },
  { key: "label_created", label: "Label Created" },
  { key: "picked_up", label: "Picked Up" },
  { key: "in_transit", label: "In Transit" },
  { key: "out_for_delivery", label: "Out for Delivery" },
  { key: "exception", label: "Exception" },
  { key: "delivered", label: "Delivered" },
  { key: "cancelled", label: "Cancelled" },
];

const SORT_FIELDS = [
  { value: "created_at", label: "Created Date" },
  { value: "rate_amount", label: "Rate Amount" },
  { value: "status", label: "Status" },
];

const DEFAULT_PAGE_SIZE = 20;

const CONTROL_CLASS =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20";

function buildFilterSearchParams(filters) {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.status) params.set("status", filters.status);
  if (filters.carrierCode) params.set("carrier_code", filters.carrierCode);
  if (filters.warehouseId) params.set("warehouse_id", filters.warehouseId);
  if (filters.dateFrom) params.set("date_from", filters.dateFrom);
  if (filters.dateTo) params.set("date_to", filters.dateTo);
  params.set("sort_by", filters.sortBy || "created_at");
  params.set("sort_dir", filters.sortDir || "desc");
  return params;
}

function extractFilename(response, fallback) {
  const disposition = response?.headers?.get?.("content-disposition") || "";
  const match = disposition.match(/filename="?([^";]+)"?/i);
  return match?.[1] || fallback;
}

function triggerBlobDownload(blob, filename) {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function formatRate(rateAmount, currency = "USD") {
  if (rateAmount === null || rateAmount === undefined || rateAmount === "") {
    return "—";
  }
  const numeric = Number(rateAmount);
  if (Number.isNaN(numeric)) return "—";
  const prefix = currency === "USD" ? "$" : `${currency} `;
  return `${prefix}${numeric.toFixed(2)}`;
}

function formatCreatedDate(isoValue) {
  if (!isoValue) return "—";
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function ShipmentListPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);
  const pageSize = Math.max(
    1,
    Number.parseInt(searchParams.get("page_size") || String(DEFAULT_PAGE_SIZE), 10) ||
      DEFAULT_PAGE_SIZE
  );
  const q = searchParams.get("q") || "";
  const status = searchParams.get("status") || "";
  const carrierCode = searchParams.get("carrier_code") || "";
  const warehouseId = searchParams.get("warehouse_id") || "";
  const dateFrom = searchParams.get("date_from") || "";
  const dateTo = searchParams.get("date_to") || "";
  const sortBy = searchParams.get("sort_by") || "created_at";
  const sortDir = searchParams.get("sort_dir") || "desc";

  const [searchInput, setSearchInput] = useState(q);
  const [shipments, setShipments] = useState([]);
  const [total, setTotal] = useState(0);
  const [countsByStatus, setCountsByStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [warehouses, setWarehouses] = useState([]);
  const [carriers, setCarriers] = useState([]);
  const [exporting, setExporting] = useState(false);
  const [busyActionId, setBusyActionId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const requestIdRef = useRef(0);

  // Sync local search input when URL `q` changes externally (e.g., Clear Filters or navigation)
  useEffect(() => {
    setSearchInput(q);
  }, [q]);

  const updateParams = useCallback(
    (updates, { resetPage = true } = {}) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(updates)) {
            if (value === null || value === undefined || value === "") {
              next.delete(key);
            } else {
              next.set(key, String(value));
            }
          }
          if (resetPage) {
            next.set("page", "1");
          }
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  // Debounce search input changes into URL search params without clobbering concurrent filter updates
  useEffect(() => {
    if (searchInput === q) return undefined;
    const timer = setTimeout(() => {
      updateParams({ q: searchInput.trim() || null }, { resetPage: true });
    }, 150);
    return () => clearTimeout(timer);
  }, [searchInput, q, updateParams]);

  // Load reference data for filter dropdowns once
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch("/warehouses").catch(() => []),
      apiFetch("/carriers").catch(() => []),
    ]).then(([whList, carrierList]) => {
      if (cancelled) return;
      setWarehouses(Array.isArray(whList) ? whList : []);
      setCarriers(Array.isArray(carrierList) ? carrierList : []);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeFilters = useMemo(
    () => ({
      q,
      status,
      carrierCode,
      warehouseId,
      dateFrom,
      dateTo,
      sortBy,
      sortDir,
    }),
    [q, status, carrierCode, warehouseId, dateFrom, dateTo, sortBy, sortDir]
  );

  const loadShipments = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError("");

    const params = buildFilterSearchParams(activeFilters);
    params.set("page", String(page));
    params.set("page_size", String(pageSize));

    try {
      const data = await apiFetch(`/shipments?${params.toString()}`);
      if (requestId !== requestIdRef.current) return;
      setShipments(Array.isArray(data?.items) ? data.items : []);
      setTotal(Number(data?.total || 0));
      setCountsByStatus(data?.counts_by_status || null);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setError(err?.message || "Failed to load shipments.");
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [activeFilters, page, pageSize]);

  useEffect(() => {
    loadShipments();
  }, [loadShipments]);

  const allStatusCount = useMemo(() => {
    if (!countsByStatus) return total;
    return Object.values(countsByStatus).reduce((sum, count) => sum + Number(count || 0), 0);
  }, [countsByStatus, total]);

  const hasActiveFilters = Boolean(
    q ||
      status ||
      carrierCode ||
      warehouseId ||
      dateFrom ||
      dateTo ||
      sortBy !== "created_at" ||
      sortDir !== "desc"
  );

  const handleClearFilters = () => {
    setSearchInput("");
    setSearchParams(new URLSearchParams(), { replace: true });
  };

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    updateParams({ q: searchInput.trim() || null }, { resetPage: true });
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const params = buildFilterSearchParams(activeFilters);
      const response = await apiFetch(`/shipments/export?${params.toString()}`, {
        rawResponse: true,
      });
      const blob = await response.blob();
      const filename = extractFilename(response, "shipments.csv");
      triggerBlobDownload(blob, filename);
      showToast("Shipments CSV exported", "success");
    } catch (err) {
      showToast(err?.message || "Failed to export shipments", "error");
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadLabel = async (shipment) => {
    setBusyActionId(`label:${shipment.id}`);
    try {
      const response = await apiFetch(`/shipments/${shipment.id}/label.pdf`, {
        rawResponse: true,
      });
      const blob = await response.blob();
      const filename = extractFilename(response, `${shipment.shipment_number}-label.pdf`);
      triggerBlobDownload(blob, filename);
    } catch (err) {
      showToast(err?.message || "Failed to download shipping label", "error");
    } finally {
      setBusyActionId(null);
    }
  };

  const handleClone = async (shipment) => {
    setBusyActionId(`clone:${shipment.id}`);
    try {
      const cloned = await apiFetch(`/shipments/${shipment.id}/clone`, {
        method: "POST",
      });
      showToast(`Cloned ${shipment.shipment_number} as draft`, "success");
      if (cloned?.id) {
        navigate(`/shipments/${cloned.id}/edit`);
      } else {
        await loadShipments();
      }
    } catch (err) {
      showToast(err?.message || "Failed to clone shipment", "error");
    } finally {
      setBusyActionId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setBusyActionId(`delete:${target.id}`);
    try {
      await apiFetch(`/shipments/${target.id}`, {
        method: "DELETE",
      });
      setDeleteTarget(null);
      showToast(`Shipment ${target.shipment_number} deleted`, "success");
      await loadShipments();
    } catch (err) {
      showToast(err?.message || "Failed to delete shipment", "error");
    } finally {
      setBusyActionId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Shipments</h1>
          <p className="mt-1 text-sm text-slate-600">
            Search, filter, track, and manage outbound shipments across carriers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={exporting}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-2xs hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {exporting ? "Exporting..." : "Export CSV"}
          </button>

          <RoleGuard permission="shipments:write">
            <Link
              to="/shipments/new"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-2xs hover:bg-indigo-700"
            >
              + New Shipment
            </Link>
          </RoleGuard>
        </div>
      </div>

      {/* Status Summary Tabs */}
      <div
        role="tablist"
        aria-label="Shipment status filter"
        className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xs"
      >
        {STATUS_TABS.map((tab) => {
          const isActive = status === tab.key;
          const count = tab.key === "" ? allStatusCount : (countsByStatus?.[tab.key] ?? 0);
          return (
            <button
              key={tab.key || "all"}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => updateParams({ status: tab.key || null }, { resetPage: true })}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                isActive
                  ? "bg-slate-900 text-white shadow-2xs"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                  isActive ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search & Filters */}
      <form
        onSubmit={handleSearchSubmit}
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="sm:col-span-2">
            <label htmlFor="shipment-search" className="block text-xs font-medium text-slate-700">
              Search
            </label>
            <input
              id="shipment-search"
              type="search"
              aria-label="Search shipments"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tracking #, shipment #, order ref, recipient..."
              className={CONTROL_CLASS}
            />
          </div>

          <div>
            <label htmlFor="filter-carrier" className="block text-xs font-medium text-slate-700">
              Carrier
            </label>
            <select
              id="filter-carrier"
              aria-label="Carrier"
              value={carrierCode}
              onChange={(e) =>
                updateParams({ carrier_code: e.target.value || null }, { resetPage: true })
              }
              className={CONTROL_CLASS}
            >
              <option value="">All Carriers</option>
              {carriers.map((carrier) => (
                <option key={carrier.code} value={carrier.code}>
                  {carrier.display_name || carrier.code}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-warehouse" className="block text-xs font-medium text-slate-700">
              Origin Warehouse
            </label>
            <select
              id="filter-warehouse"
              aria-label="Origin Warehouse"
              value={warehouseId}
              onChange={(e) =>
                updateParams({ warehouse_id: e.target.value || null }, { resetPage: true })
              }
              className={CONTROL_CLASS}
            >
              <option value="">All Warehouses</option>
              {warehouses.map((wh) => (
                <option key={wh.id} value={wh.id}>
                  {wh.code ? `${wh.code} — ${wh.name}` : wh.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-date-from" className="block text-xs font-medium text-slate-700">
              Date From
            </label>
            <input
              id="filter-date-from"
              type="date"
              aria-label="Date From"
              value={dateFrom}
              onChange={(e) =>
                updateParams({ date_from: e.target.value || null }, { resetPage: true })
              }
              className={CONTROL_CLASS}
            />
          </div>

          <div>
            <label htmlFor="filter-date-to" className="block text-xs font-medium text-slate-700">
              Date To
            </label>
            <input
              id="filter-date-to"
              type="date"
              aria-label="Date To"
              value={dateTo}
              onChange={(e) =>
                updateParams({ date_to: e.target.value || null }, { resetPage: true })
              }
              className={CONTROL_CLASS}
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <label htmlFor="sort-by" className="block text-xs font-medium text-slate-700">
                Sort By
              </label>
              <select
                id="sort-by"
                aria-label="Sort By"
                value={sortBy}
                onChange={(e) => updateParams({ sort_by: e.target.value }, { resetPage: true })}
                className={CONTROL_CLASS}
              >
                {SORT_FIELDS.map((field) => (
                  <option key={field.value} value={field.value}>
                    {field.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sort-dir" className="block text-xs font-medium text-slate-700">
                Order
              </label>
              <select
                id="sort-dir"
                aria-label="Sort Direction"
                value={sortDir}
                onChange={(e) => updateParams({ sort_dir: e.target.value }, { resetPage: true })}
                className={CONTROL_CLASS}
              >
                <option value="desc">Descending</option>
                <option value="asc">Ascending</option>
              </select>
            </div>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Clear Filters
            </button>
          )}
        </div>
      </form>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={loadShipments}
            className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      {/* Shipments Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Shipment #
                </th>
                <th scope="col" className="px-4 py-3">
                  Status
                </th>
                <th scope="col" className="px-4 py-3">
                  Carrier &amp; Service
                </th>
                <th scope="col" className="px-4 py-3">
                  Tracking #
                </th>
                <th scope="col" className="px-4 py-3">
                  Recipient
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Rate
                </th>
                <th scope="col" className="px-4 py-3">
                  Created
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Actions
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200 bg-white">
              {loading ? (
                Array.from({ length: 5 }, (_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="px-4 py-3.5" colSpan={8}>
                      <div className="h-4 w-full rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : shipments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center">
                    <p className="text-sm font-medium text-slate-900">No shipments found</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {hasActiveFilters
                        ? "Try adjusting or clearing your active search and filter criteria."
                        : "Get started by creating your first outbound shipment."}
                    </p>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={handleClearFilters}
                        className="mt-4 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Clear Filters
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                shipments.map((shipment) => {
                  const canDownloadLabel =
                    shipment.status !== "draft" && shipment.status !== "cancelled";
                  const recipient = shipment.recipient_snapshot || {};
                  const cityState = [recipient.city, recipient.state].filter(Boolean).join(", ");
                  const isDownloadingLabel = busyActionId === `label:${shipment.id}`;
                  const isCloning = busyActionId === `clone:${shipment.id}`;

                  return (
                    <tr key={shipment.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3.5 align-top">
                        <Link
                          to={`/shipments/${shipment.id}`}
                          className="font-semibold text-indigo-600 hover:text-indigo-800 hover:underline"
                        >
                          {shipment.shipment_number}
                        </Link>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {shipment.order_reference || "—"}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 align-top">
                        <StatusBadge status={shipment.status} />
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 align-top">
                        {shipment.carrier_code ? (
                          <div>
                            <CarrierBadge carrierCode={shipment.carrier_code} />
                            {shipment.service_level && (
                              <div className="mt-1 text-xs text-slate-600">
                                {shipment.service_level}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 align-top font-mono text-xs text-slate-700">
                        {shipment.tracking_number || "—"}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 align-top">
                        <div className="font-medium text-slate-900">
                          {recipient.contact_name || "—"}
                        </div>
                        {cityState && <div className="text-xs text-slate-500">{cityState}</div>}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 text-right align-top font-medium text-slate-900 tabular-nums">
                        {formatRate(shipment.rate_amount, shipment.currency)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 align-top text-xs text-slate-600">
                        {formatCreatedDate(shipment.created_at)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 text-right align-top">
                        <div className="inline-flex items-center justify-end gap-2">
                          <Link
                            to={`/shipments/${shipment.id}`}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            View
                          </Link>

                          {canDownloadLabel && (
                            <button
                              type="button"
                              onClick={() => handleDownloadLabel(shipment)}
                              disabled={isDownloadingLabel}
                              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              {isDownloadingLabel ? "Downloading..." : "Download Label"}
                            </button>
                          )}

                          <RoleGuard permission="shipments:write">
                            <button
                              type="button"
                              onClick={() => handleClone(shipment)}
                              disabled={isCloning}
                              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              {isCloning ? "Cloning..." : "Clone"}
                            </button>
                          </RoleGuard>

                          <RoleGuard permission="shipments:delete">
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(shipment)}
                              disabled={busyActionId !== null}
                              className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                            >
                              Delete
                            </button>
                          </RoleGuard>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {total > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={(nextPage) => updateParams({ page: nextPage }, { resetPage: false })}
          />
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Shipment"
        message={
          deleteTarget
            ? `Are you sure you want to permanently delete ${deleteTarget.shipment_number}? This action cannot be undone.`
            : ""
        }
        confirmLabel="Confirm Delete"
        cancelLabel="Cancel"
        danger
        loading={Boolean(deleteTarget && busyActionId === `delete:${deleteTarget.id}`)}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!busyActionId?.startsWith("delete:")) {
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
}

export default ShipmentListPage;
