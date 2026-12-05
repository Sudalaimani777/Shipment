import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError, apiFetch } from "../api/client";
import { CarrierBadge } from "../components/CarrierBadge";
import { StatusBadge } from "../components/StatusBadge";

const CATEGORY_STYLES = {
  audit: "bg-slate-100 text-slate-700 ring-slate-200",
  tracking: "bg-indigo-50 text-indigo-700 ring-indigo-200",
};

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

function formatLocationLine(address) {
  const safe = address || {};
  const cityState = [safe.city, safe.state].filter(Boolean).join(", ");
  const cityPostal = [cityState, safe.postal_code].filter(Boolean).join(" ");
  return [cityPostal, safe.country ? `(${safe.country})` : ""].filter(Boolean).join(" ");
}

export function TrackingPage() {
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get("tracking_number") || searchParams.get("q") || "";

  const [trackingInput, setTrackingInput] = useState(initialQuery);
  const [searchedNumber, setSearchedNumber] = useState("");
  const [shipment, setShipment] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");

  const lookupTracking = useCallback(async (rawTrackingNumber) => {
    const trimmed = rawTrackingNumber.trim();
    if (!trimmed) return;

    setLoading(true);
    setError("");
    setNotFound(false);
    setShipment(null);
    setSearchedNumber(trimmed);

    try {
      const data = await apiFetch(`/shipments/track/${encodeURIComponent(trimmed)}`);
      setShipment(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
      } else {
        setError(err?.message || "Failed to look up tracking number.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialQuery.trim()) {
      lookupTracking(initialQuery);
    }
  }, [initialQuery, lookupTracking]);

  const handleSubmit = (event) => {
    event.preventDefault();
    lookupTracking(trackingInput);
  };

  const sortedEvents = useMemo(() => {
    const events = Array.isArray(shipment?.events) ? shipment.events : [];
    return [...events].sort(
      (a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime()
    );
  }, [shipment]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Track Shipment</h1>
        <p className="mt-1 text-sm text-slate-600">
          Enter a carrier tracking number to view current delivery status and milestone history.
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs">
        <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label
              htmlFor="tracking-number-input"
              className="block text-sm font-medium text-slate-700"
            >
              Tracking Number
            </label>
            <input
              id="tracking-number-input"
              name="tracking_number"
              type="text"
              value={trackingInput}
              onChange={(event) => setTrackingInput(event.target.value)}
              placeholder="e.g. FDX-77889900"
              className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-2xs placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !trackingInput.trim()}
            className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Tracking..." : "Track Shipment"}
          </button>
        </form>
      </section>

      {loading && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-10 text-sm text-slate-600 shadow-2xs"
        >
          <span className="mr-3 h-4 w-4 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          Looking up tracking number...
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {!loading && notFound && (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-2xs">
          <p className="text-base font-semibold text-slate-900">
            No shipment found for tracking number &ldquo;{searchedNumber}&rdquo;.
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Verify the tracking number and try again, or browse all shipments.
          </p>
        </div>
      )}

      {!loading && !notFound && !error && !shipment && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white/70 p-8 text-center text-sm text-slate-500">
          Enter a tracking number above to inspect carrier status, route details, and timeline events.
        </div>
      )}

      {!loading && shipment && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-xl font-semibold text-slate-900">
                    {shipment.shipment_number}
                  </h2>
                  <StatusBadge status={shipment.status} />
                  {shipment.carrier_code && <CarrierBadge carrierCode={shipment.carrier_code} />}
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-slate-600">
                  <span>
                    Tracking #:{" "}
                    <strong className="font-mono text-xs font-semibold text-slate-900">
                      {shipment.tracking_number || searchedNumber}
                    </strong>
                  </span>
                  <span>
                    Order Ref:{" "}
                    <strong className="font-medium text-slate-900">
                      {shipment.order_reference || "—"}
                    </strong>
                  </span>
                  {shipment.service_level && (
                    <span>
                      Service:{" "}
                      <strong className="font-medium text-slate-900">
                        {shipment.service_level}
                      </strong>
                    </span>
                  )}
                  {shipment.estimated_delivery_at && (
                    <span>
                      Est. Delivery:{" "}
                      <strong className="font-medium text-slate-900">
                        {formatDateTime(shipment.estimated_delivery_at)}
                      </strong>
                    </span>
                  )}
                </div>
              </div>

              <Link
                to={`/shipments/${shipment.id}`}
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
              >
                View Full Shipment Details
              </Link>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 md:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Origin
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {shipment.origin_snapshot?.name || shipment.origin_snapshot?.code || "Warehouse"}
                </p>
                {formatLocationLine(shipment.origin_snapshot) && (
                  <p className="mt-0.5 text-sm text-slate-600">
                    {formatLocationLine(shipment.origin_snapshot)}
                  </p>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Recipient
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {shipment.recipient_snapshot?.contact_name ||
                    shipment.recipient_snapshot?.label ||
                    "Recipient"}
                </p>
                {shipment.recipient_snapshot?.address_line1 && (
                  <p className="mt-0.5 text-sm text-slate-600">
                    {shipment.recipient_snapshot.address_line1}
                  </p>
                )}
                {formatLocationLine(shipment.recipient_snapshot) && (
                  <p className="mt-0.5 text-sm text-slate-600">
                    {formatLocationLine(shipment.recipient_snapshot)}
                  </p>
                )}
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs">
            <h3 className="text-base font-semibold text-slate-900">Tracking Timeline</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Chronological record of carrier milestones and shipment updates.
            </p>

            {sortedEvents.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
                No tracking events recorded yet.
              </div>
            ) : (
              <ol
                data-testid="tracking-timeline"
                className="mt-5 space-y-4 border-l-2 border-slate-200 pl-5"
              >
                {sortedEvents.map((event) => {
                  const catClass =
                    CATEGORY_STYLES[event.category] ||
                    "bg-slate-100 text-slate-700 ring-slate-200";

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
        </div>
      )}
    </div>
  );
}

export default TrackingPage;
