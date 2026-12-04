export const STATUS_META = {
  draft: {
    label: "Draft",
    classes: "bg-slate-100 text-slate-700 ring-slate-200",
    dot: "bg-slate-400",
  },
  label_created: {
    label: "Label Created",
    classes: "bg-sky-50 text-sky-700 ring-sky-200",
    dot: "bg-sky-500",
  },
  picked_up: {
    label: "Picked Up",
    classes: "bg-indigo-50 text-indigo-700 ring-indigo-200",
    dot: "bg-indigo-500",
  },
  in_transit: {
    label: "In Transit",
    classes: "bg-violet-50 text-violet-700 ring-violet-200",
    dot: "bg-violet-500",
  },
  out_for_delivery: {
    label: "Out for Delivery",
    classes: "bg-amber-50 text-amber-800 ring-amber-200",
    dot: "bg-amber-500",
  },
  exception: {
    label: "Exception",
    classes: "bg-rose-50 text-rose-700 ring-rose-200",
    dot: "bg-rose-500",
  },
  delivered: {
    label: "Delivered",
    classes: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    dot: "bg-emerald-500",
  },
  cancelled: {
    label: "Cancelled",
    classes: "bg-zinc-100 text-zinc-600 ring-zinc-200",
    dot: "bg-zinc-400",
  },
};

export function StatusBadge({ status, className = "" }) {
  const meta = STATUS_META[status] || {
    label: status ? String(status).replace(/_/g, " ") : "Unknown",
    classes: "bg-slate-100 text-slate-700 ring-slate-200",
    dot: "bg-slate-400",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${meta.classes} ${className}`.trim()}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
      {meta.label}
    </span>
  );
}

export default StatusBadge;
