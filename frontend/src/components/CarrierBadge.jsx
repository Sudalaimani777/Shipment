export const CARRIER_META = {
  fedex: {
    label: "FedEx",
    classes: "bg-purple-50 text-purple-800 ring-purple-200",
  },
  ups: {
    label: "UPS",
    classes: "bg-amber-50 text-amber-900 ring-amber-200",
  },
  dhl: {
    label: "DHL Express",
    classes: "bg-yellow-50 text-red-800 ring-yellow-300",
  },
};

export function CarrierBadge({ carrierCode, className = "" }) {
  const normalized = carrierCode ? String(carrierCode).toLowerCase() : "";
  const meta = CARRIER_META[normalized] || {
    label: carrierCode ? String(carrierCode).toUpperCase() : "Unknown",
    classes: "bg-slate-100 text-slate-700 ring-slate-200",
  };

  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold tracking-tight ring-1 ring-inset ${meta.classes} ${className}`.trim()}
    >
      {meta.label}
    </span>
  );
}

export default CarrierBadge;
