import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiFetch } from "../api/client";
import { RoleGuard } from "../auth/RoleGuard";
import { CarrierBadge } from "../components/CarrierBadge";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { DocumentsPanel } from "../components/DocumentsPanel";
import { STATUS_META, StatusBadge } from "../components/StatusBadge";
import { useToast } from "../components/ToastProvider";

const ALLOWED_NEXT_STATUSES = {
  draft: ["label_created", "cancelled"],
  label_created: ["picked_up", "cancelled"],
  picked_up: ["in_transit"],
  in_transit: ["out_for_delivery", "exception"],
  out_for_delivery: ["delivered", "exception"],
  exception: ["in_transit", "delivered"],
  delivered: [],
  cancelled: [],
};

const ADVANCE_TRACKING_STATUSES = new Set([
  "label_created",
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "exception",
]);

const SIMULATE_EXCEPTION_STATUSES = new Set(["in_transit", "out_for_delivery"]);

const CATEGORY_STYLES = {
  audit: "bg-slate-100 text-slate-700 ring-slate-200",
  tracking: "bg-indigo-50 text-indigo-700 ring-indigo-200",
};

function formatRate(rateAmount, currency = "USD") {
  if (rateAmount === null || rateAmount === undefined || rateAmount === "") {
    return "—";
  }
  const numeric = Number(rateAmount);
  if (Number.isNaN(numeric)) return "—";
  const prefix = currency === "USD" ? "$" : `${currency} `;
  return `${prefix}${numeric.toFixed(2)}`;
}

function formatDateTime(isoValue) {
  if (!isoValue) return "—";
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDateOnly(isoDate) {
  if (!isoDate) return "—";
  const normalized = String(isoDate).slice(0, 10);
  const parsed = new Date(`${normalized}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return normalized;
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function extractFilename(response, fallback) {
  const disposition = response?.headers?.get?.("content-disposition") || "";
  const match = disposition.match(/filename="?([^";]+)"?/i);
  return match?.[1] || fallback;
}

function AddressCard({ title, badge, address }) {
  const safe = address || {};
  const cityStatePostal = [safe.city, safe.state].filter(Boolean).join(", ");
  const fullCityLine = [cityStatePostal, safe.postal_code].filter(Boolean).join(" ");

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {badge && (
          <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
            {badge}
          </span>
        )}
      </div>

      <dl className="mt-3 space-y-1.5 text-sm text-slate-600">
        {safe.name && <dd className="font-semibold text-slate-900">{safe.name}</dd>}
        {safe.contact_name && (
          <dd className={safe.name ? "text-slate-700" : "font-semibold text-slate-900"}>
            {safe.contact_name}
          </dd>
        )}
        {safe.phone && <dd>{safe.phone}</dd>}
        {safe.email && <dd className="text-slate-500">{safe.email}</dd>}
        {safe.address_line1 && <dd className="pt-1 text-slate-700">{safe.address_line1}</dd>}
        {safe.address_line2 && <dd className="text-slate-700">{safe.address_line2}</dd>}
        {(fullCityLine || safe.country) && (
          <dd className="text-slate-700">
            {fullCityLine}
            {safe.country ? ` (${safe.country})` : ""}
          </dd>
        )}
      </dl>
    </section>
  );
}

export function ShipmentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [shipment, setShipment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyAction, setBusyAction] = useState(null);
  const [voidDialogOpen, setVoidDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [nextStatus, setNextStatus] = useState("");
  const [statusLocation, setStatusLocation] = useState("");

  const loadShipment = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiFetch(`/shipments/${id}`);
      setShipment(data);
    } catch (err) {
      setError(err?.message || "Failed to load shipment details.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadShipment();
  }, [loadShipment]);

  const allowedNextStatuses = useMemo(
    () => (shipment?.status ? ALLOWED_NEXT_STATUSES[shipment.status] || [] : []),
    [shipment?.status]
  );

  useEffect(() => {
    setNextStatus(allowedNextStatuses[0] || "");
  }, [allowedNextStatuses]);

  const sortedEvents = useMemo(() => {
    const events = Array.isArray(shipment?.events) ? shipment.events : [];
    return [...events].sort(
      (a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime()
    );
  }, [shipment]);

  const handleDownloadPdf = async () => {
    if (!shipment) return;
    setBusyAction("pdf");
    try {
      const response = await apiFetch(`/shipments/${shipment.id}/label.pdf`, {
        rawResponse: true,
      });
      const blob = await response.blob();
      const filename = extractFilename(response, `label-${shipment.shipment_number}.pdf`);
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
    } catch (err) {
      showToast(err?.message || "Failed to download PDF label", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleClone = async () => {
    if (!shipment) return;
    setBusyAction("clone");
    try {
      const cloned = await apiFetch(`/shipments/${shipment.id}/clone`, {
        method: "POST",
      });
      showToast(`Cloned ${shipment.shipment_number} as draft`, "success");
      navigate(`/shipments/${cloned.id}/edit`);
    } catch (err) {
      showToast(err?.message || "Failed to clone shipment", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmVoid = async () => {
    if (!shipment) return;
    setBusyAction("void");
    try {
      const updated = await apiFetch(`/shipments/${shipment.id}/void`, {
        method: "POST",
      });
      setShipment(updated);
      setVoidDialogOpen(false);
      showToast(`Shipment ${shipment.shipment_number} voided`, "success");
    } catch (err) {
      showToast(err?.message || "Failed to void shipment", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleAdvanceTracking = async (forceException = false) => {
    if (!shipment) return;
    setBusyAction(forceException ? "exception" : "advance");
    try {
      const updated = await apiFetch(`/shipments/${shipment.id}/advance-tracking`, {
        method: "POST",
        body: JSON.stringify({ force_exception: forceException }),
      });
      setShipment(updated);
      showToast(
        forceException ? "Carrier exception simulated" : "Tracking milestone updated",
        forceException ? "warning" : "success"
      );
    } catch (err) {
      showToast(err?.message || "Failed to update tracking status", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdateStatus = async (event) => {
    event.preventDefault();
    if (!shipment || !nextStatus) return;
    setBusyAction("status");
    try {
      const payload = { status: nextStatus };
      const trimmedLocation = statusLocation.trim();
      if (trimmedLocation) {
        payload.location = trimmedLocation;
      }
      const updated = await apiFetch(`/shipments/${shipment.id}/status`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setShipment(updated);
      setStatusLocation("");
      showToast(
        `Status updated to ${STATUS_META[nextStatus]?.label || nextStatus}`,
        "success"
      );
    } catch (err) {
      showToast(err?.message || "Failed to update shipment status", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!shipment) return;
    setBusyAction("delete");
    try {
      await apiFetch(`/shipments/${shipment.id}`, {
        method: "DELETE",
      });
      setDeleteDialogOpen(false);
      showToast(`Shipment ${shipment.shipment_number} deleted`, "success");
      navigate("/shipments");
    } catch (err) {
      showToast(err?.message || "Failed to delete shipment", "error");
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-12 text-sm text-slate-600 shadow-2xs"
      >
        <span className="mr-3 h-4 w-4 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
        Loading shipment details...
      </div>
    );
  }

  if (error || !shipment) {
    return (
      <div className="space-y-4">
        <Link
          to="/shipments"
          className="inline-block text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
        >
          ← Back to Shipments
        </Link>
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{error || "Shipment not found."}</span>
          <button
            type="button"
            onClick={loadShipment}
            className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const canDownloadLabel = shipment.status !== "draft" && shipment.status !== "cancelled";
  const canEditDraft = shipment.status === "draft";
  const canVoid = shipment.status === "draft" || shipment.status === "label_created";
  const canAdvanceTracking = ADVANCE_TRACKING_STATUSES.has(shipment.status);
  const canSimulateException = SIMULATE_EXCEPTION_STATUSES.has(shipment.status);

  return (
    <div className="space-y-6">
      {/* Header & Role/Status-Gated Actions */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs">
        <div className="mb-3">
          <Link
            to="/shipments"
            className="text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline"
          >
            ← Back to Shipments
          </Link>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                {shipment.shipment_number}
              </h1>
              <StatusBadge status={shipment.status} />
              {shipment.carrier_code && <CarrierBadge carrierCode={shipment.carrier_code} />}
              {shipment.shipment_type && (
                <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                  {shipment.shipment_type}
                </span>
              )}
              {shipment.mode && (
                <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                  {shipment.mode}
                </span>
              )}
              {shipment.priority && (
                <span className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
                  {shipment.priority}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-slate-600">
              <span>
                Order Ref:{" "}
                <strong className="font-medium text-slate-900">
                  {shipment.order_reference || "—"}
                </strong>
              </span>
              {shipment.tracking_number && (
                <span>
                  Tracking #:{" "}
                  <strong className="font-mono text-xs font-semibold text-slate-900">
                    {shipment.tracking_number}
                  </strong>
                </span>
              )}
              {shipment.service_level && (
                <span>
                  Service:{" "}
                  <strong className="font-medium text-slate-900">{shipment.service_level}</strong>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canDownloadLabel && (
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={busyAction !== null}
                className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-indigo-700 disabled:opacity-50"
              >
                {busyAction === "pdf" ? "Downloading..." : "Download PDF Label"}
              </button>
            )}

            <RoleGuard permission="shipments:write">
              {canEditDraft && (
                <Link
                  to={`/shipments/${shipment.id}/edit`}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  Edit Draft
                </Link>
              )}

              <button
                type="button"
                onClick={handleClone}
                disabled={busyAction !== null}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-50"
              >
                {busyAction === "clone" ? "Cloning..." : "Clone"}
              </button>
            </RoleGuard>

            <RoleGuard anyPermission={["shipments:status", "shipments:write"]}>
              {canAdvanceTracking && (
                <button
                  type="button"
                  onClick={() => handleAdvanceTracking(false)}
                  disabled={busyAction !== null}
                  className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
                >
                  {busyAction === "advance" ? "Advancing..." : "Advance Tracking"}
                </button>
              )}

              {canSimulateException && (
                <button
                  type="button"
                  onClick={() => handleAdvanceTracking(true)}
                  disabled={busyAction !== null}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  {busyAction === "exception" ? "Simulating..." : "Simulate Exception"}
                </button>
              )}
            </RoleGuard>

            <RoleGuard permission="shipments:write">
              {canVoid && (
                <button
                  type="button"
                  onClick={() => setVoidDialogOpen(true)}
                  disabled={busyAction !== null}
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                >
                  Void Shipment
                </button>
              )}
            </RoleGuard>

            <RoleGuard permission="shipments:delete">
              <button
                type="button"
                onClick={() => setDeleteDialogOpen(true)}
                disabled={busyAction !== null}
                className="rounded-lg border border-rose-300 bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-rose-700 disabled:opacity-50"
              >
                Delete Shipment
              </button>
            </RoleGuard>
          </div>
        </div>

        <RoleGuard anyPermission={["shipments:status", "shipments:write"]}>
          {allowedNextStatuses.length > 0 && (
            <form
              onSubmit={handleUpdateStatus}
              className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4"
            >
              <div>
                <label
                  htmlFor="next-status-select"
                  className="block text-xs font-medium text-slate-700"
                >
                  Next Status
                </label>
                <select
                  id="next-status-select"
                  aria-label="Next Status"
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value)}
                  disabled={busyAction !== null}
                  className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 shadow-2xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                >
                  {allowedNextStatuses.map((st) => (
                    <option key={st} value={st}>
                      {STATUS_META[st]?.label || st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="status-location-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Location (Optional)
                </label>
                <input
                  id="status-location-input"
                  type="text"
                  maxLength={120}
                  value={statusLocation}
                  onChange={(e) => setStatusLocation(e.target.value)}
                  disabled={busyAction !== null}
                  placeholder="e.g. Dallas Hub, TX"
                  className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 shadow-2xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <button
                type="submit"
                disabled={busyAction !== null || !nextStatus}
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              >
                {busyAction === "status" ? "Updating..." : "Update Status"}
              </button>
            </form>
          )}
        </RoleGuard>
      </div>

      {/* Summary Grid: Origin, Recipient, Parcel & Rate */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <AddressCard
          title="Origin Warehouse"
          badge={shipment.origin_snapshot?.code}
          address={shipment.origin_snapshot}
        />

        <AddressCard
          title="Recipient Address"
          badge={shipment.recipient_snapshot?.label}
          address={shipment.recipient_snapshot}
        />

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-semibold text-slate-900">Parcel &amp; Rate Summary</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500">Classification</dt>
              <dd className="font-medium text-slate-900">
                {[shipment.shipment_type, shipment.mode, shipment.priority]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500">Packages</dt>
              <dd className="font-medium text-slate-900 tabular-nums">
                {shipment.packages_count ?? 1}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500">Dimensions</dt>
              <dd className="font-medium text-slate-900 tabular-nums">
                {shipment.length_cm} × {shipment.width_cm} × {shipment.height_cm} cm
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500">Weight / Volumetric</dt>
              <dd className="font-medium text-slate-900 tabular-nums">
                {shipment.weight_kg} kg
                {shipment.volumetric_weight_kg != null
                  ? ` / ${Number(shipment.volumetric_weight_kg).toFixed(2)} kg`
                  : ""}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500">Driver</dt>
              <dd className="text-slate-700">
                {shipment.driver_name
                  ? `${shipment.driver_name}${shipment.driver_phone ? ` (${shipment.driver_phone})` : ""}`
                  : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500">Ship / Delivery Date</dt>
              <dd className="text-xs text-slate-700">
                {formatDateOnly(shipment.shipment_date)} → {formatDateOnly(shipment.delivery_date)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500">Carrier Rate</dt>
              <dd className="font-semibold text-slate-900 tabular-nums">
                {formatRate(shipment.rate_amount, shipment.currency)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500">Subtotal Charges</dt>
              <dd className="font-medium text-slate-900 tabular-nums">
                {formatRate(shipment.subtotal_charges, shipment.currency)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500">Total Charges</dt>
              <dd className="font-semibold text-slate-900 tabular-nums">
                {formatRate(shipment.total_charges, shipment.currency)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500">Est. Delivery</dt>
              <dd className="text-slate-700">{formatDateTime(shipment.estimated_delivery_at)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
              <dt className="text-slate-500">Created</dt>
              <dd className="text-xs text-slate-600">{formatDateTime(shipment.created_at)}</dd>
            </div>
            {shipment.booked_at && (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">Booked</dt>
                <dd className="text-xs text-slate-600">{formatDateTime(shipment.booked_at)}</dd>
              </div>
            )}
            {shipment.voided_at && (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">Voided</dt>
                <dd className="text-xs text-rose-700">{formatDateTime(shipment.voided_at)}</dd>
              </div>
            )}
          </dl>
        </section>
      </div>

      {/* Chronological Tracking & Audit Timeline */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs">
        <h2 className="text-base font-semibold text-slate-900">Tracking &amp; Audit Timeline</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Chronological record of carrier milestones and portal lifecycle events.
        </p>

        {sortedEvents.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
            No timeline events recorded yet.
          </div>
        ) : (
          <ol className="mt-5 space-y-4 border-l-2 border-slate-200 pl-5">
            {sortedEvents.map((event) => {
              const catClass =
                CATEGORY_STYLES[event.category] || "bg-slate-100 text-slate-700 ring-slate-200";

              return (
                <li key={event.id} className="relative">
                  <span
                    aria-hidden="true"
                    className={`absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white ${
                      event.category === "tracking" ? "bg-indigo-600" : "bg-slate-400"
                    }`}
                  />
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1 ring-inset ${catClass}`}
                        >
                          {event.category}
                        </span>
                        <StatusBadge status={event.status} />
                        {event.location && (
                          <span className="text-xs font-medium text-slate-600">
                            {event.location}
                          </span>
                        )}
                      </div>
                      <time
                        dateTime={event.occurred_at}
                        className="text-xs text-slate-500 tabular-nums"
                      >
                        {formatDateTime(event.occurred_at)}
                      </time>
                    </div>
                    <p className="mt-2 text-sm text-slate-800">{event.description}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Supporting Documents */}
      <DocumentsPanel shipmentId={shipment.id} />

      <ConfirmDialog
        open={voidDialogOpen}
        title="Void Shipment"
        message={`Are you sure you want to void ${shipment.shipment_number}? This cancels the shipment and voids any unused carrier label.`}
        confirmLabel="Confirm Void"
        cancelLabel="Keep Shipment"
        danger
        loading={busyAction === "void"}
        onConfirm={handleConfirmVoid}
        onCancel={() => {
          if (busyAction !== "void") setVoidDialogOpen(false);
        }}
      />

      <ConfirmDialog
        open={deleteDialogOpen}
        title="Delete Shipment"
        message={`Are you sure you want to permanently delete ${shipment.shipment_number}? This action cannot be undone.`}
        confirmLabel="Confirm Delete"
        cancelLabel="Cancel"
        danger
        loading={busyAction === "delete"}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (busyAction !== "delete") setDeleteDialogOpen(false);
        }}
      />
    </div>
  );
}

export default ShipmentDetailPage;
