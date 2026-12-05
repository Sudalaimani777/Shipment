import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../api/client";
import { RoleGuard } from "../auth/RoleGuard";
import { StatusBadge } from "../components/StatusBadge";

const SHIPMENT_STATUSES = [
  "draft",
  "label_created",
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "exception",
  "delivered",
  "cancelled",
];

function formatCurrency(amount, currency = "USD") {
  const numeric = Number(amount ?? 0);
  if (Number.isNaN(numeric)) return "$0.00";
  const code = currency || "USD";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(numeric);
  } catch {
    return `${code} ${numeric.toFixed(2)}`;
  }
}

export function DashboardPage() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadStats = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiFetch("/shipments/stats");
      setStats(data);
    } catch (err) {
      setError(err?.message || "Failed to load dashboard statistics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const counts = stats?.counts_by_status || {};
  const inTransitCount =
    (counts.picked_up || 0) + (counts.in_transit || 0) + (counts.out_for_delivery || 0);
  const exceptionCount = counts.exception || 0;
  const deliveredCount = counts.delivered || 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Dashboard</h1>
          <p className="mt-1 text-sm text-slate-600">
            Shipment overview, status distribution, and quick dispatch actions.
          </p>
        </div>

        <div data-testid="dashboard-quick-actions" className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/shipments"
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            All Shipments
          </Link>
          <Link
            to="/tracking"
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            Track Shipment
          </Link>
          <RoleGuard permission="shipments:write">
            <Link
              to="/shipments/new"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-indigo-700"
            >
              + New Shipment
            </Link>
          </RoleGuard>
        </div>
      </div>

      {loading && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-12 text-sm text-slate-600 shadow-2xs"
        >
          <span className="mr-3 h-4 w-4 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          Loading dashboard metrics...
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={loadStats}
            className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && stats && (
        <>
          <section
            aria-label="Key performance indicators"
            data-testid="dashboard-kpis"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Total Shipments
              </p>
              <p className="mt-2 text-3xl font-semibold text-slate-900 tabular-nums">
                {stats.total_shipments ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500">All recorded shipments</p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Total Charges
              </p>
              <p className="mt-2 text-3xl font-semibold text-slate-900 tabular-nums">
                {formatCurrency(stats.total_charges, stats.currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Currency: {stats.currency || "USD"}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                In Transit
              </p>
              <p className="mt-2 text-3xl font-semibold text-indigo-700 tabular-nums">
                {inTransitCount}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Picked up, in transit &amp; out for delivery
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Exceptions / Delivered
              </p>
              <p className="mt-2 text-3xl font-semibold text-slate-900 tabular-nums">
                <span className="text-rose-700">{exceptionCount}</span>
                <span className="mx-1.5 text-slate-300">/</span>
                <span className="text-emerald-700">{deliveredCount}</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {exceptionCount} exceptions · {deliveredCount} delivered
              </p>
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Shipments by Status</h2>
              <span className="text-xs text-slate-500">
                Click any status card to filter shipments
              </span>
            </div>

            <div
              data-testid="dashboard-status-breakdown"
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              {SHIPMENT_STATUSES.map((status) => (
                <Link
                  key={status}
                  to={`/shipments?status=${status}`}
                  data-testid={`status-card-${status}`}
                  className="group flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-2xs transition-all hover:border-indigo-300 hover:shadow-xs"
                >
                  <div className="space-y-2">
                    <StatusBadge status={status} />
                    <p className="text-xs text-slate-500 group-hover:text-indigo-700">
                      View shipments →
                    </p>
                  </div>
                  <span className="text-2xl font-semibold text-slate-900 tabular-nums">
                    {counts[status] ?? 0}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default DashboardPage;
