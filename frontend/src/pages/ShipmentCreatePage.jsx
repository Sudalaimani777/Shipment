import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiFetch } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { RoleGuard } from "../auth/RoleGuard";
import { AddressForm } from "../components/AddressForm";
import { CarrierBadge } from "../components/CarrierBadge";
import { useToast } from "../components/ToastProvider";

const CONTROL_CLASS =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";

const EMPTY_RECIPIENT = {
  label: "",
  contact_name: "",
  phone: "",
  email: "",
  address_line1: "",
  address_line2: "",
  city: "",
  state: "",
  postal_code: "",
  country: "US",
};

const EMPTY_PARCEL = {
  length_cm: "",
  width_cm: "",
  height_cm: "",
  weight_kg: "",
};

const PARCEL_FIELDS = [
  { name: "length_cm", label: "Length (cm)", placeholder: "30.00" },
  { name: "width_cm", label: "Width (cm)", placeholder: "20.00" },
  { name: "height_cm", label: "Height (cm)", placeholder: "15.00" },
  { name: "weight_kg", label: "Weight (kg)", placeholder: "2.50" },
];

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function formatCurrency(amount, currency = "USD") {
  const numeric = Number(amount);
  if (Number.isNaN(numeric)) return "—";
  const prefix = currency === "USD" ? "$" : `${currency} `;
  return `${prefix}${numeric.toFixed(2)}`;
}

function formatDeliveryDate(isoString) {
  if (!isoString) return "";
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function mapRecipientFromSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return { ...EMPTY_RECIPIENT };
  return {
    label: snapshot.label || "",
    contact_name: snapshot.contact_name || "",
    phone: snapshot.phone || "",
    email: snapshot.email || "",
    address_line1: snapshot.address_line1 || "",
    address_line2: snapshot.address_line2 || "",
    city: snapshot.city || "",
    state: snapshot.state || "",
    postal_code: snapshot.postal_code || "",
    country: (snapshot.country || "US").toUpperCase(),
  };
}

function buildRecipientPayload(recipient) {
  return {
    label: recipient.label?.trim() || null,
    contact_name: recipient.contact_name.trim(),
    phone: recipient.phone.trim(),
    email: recipient.email?.trim() || null,
    address_line1: recipient.address_line1.trim(),
    address_line2: recipient.address_line2?.trim() || null,
    city: recipient.city.trim(),
    state: recipient.state.trim(),
    postal_code: recipient.postal_code.trim(),
    country: recipient.country.trim().toUpperCase(),
  };
}

function validateForm({ originWarehouseId, recipient, parcel }) {
  const fieldErrors = {
    originWarehouseId: "",
    recipient: {},
    parcel: {},
  };

  if (!originWarehouseId) {
    fieldErrors.originWarehouseId = "Select an origin warehouse.";
  }

  const requiredRecipientFields = [
    ["contact_name", "Contact name is required."],
    ["phone", "Phone number is required."],
    ["address_line1", "Address line 1 is required."],
    ["city", "City is required."],
    ["state", "State is required."],
    ["postal_code", "Postal code is required."],
  ];

  for (const [key, msg] of requiredRecipientFields) {
    if (!String(recipient[key] ?? "").trim()) {
      fieldErrors.recipient[key] = msg;
    }
  }

  const country = String(recipient.country ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) {
    fieldErrors.recipient.country = "Enter a 2-letter ISO country code.";
  }

  const email = String(recipient.email ?? "").trim();
  if (email && !EMAIL_PATTERN.test(email)) {
    fieldErrors.recipient.email = "Enter a valid email address.";
  }

  for (const field of PARCEL_FIELDS) {
    const val = Number(parcel[field.name]);
    if (!Number.isFinite(val) || val <= 0) {
      fieldErrors.parcel[field.name] = "Must be greater than 0.";
    }
  }

  const hasErrors =
    Boolean(fieldErrors.originWarehouseId) ||
    Object.keys(fieldErrors.recipient).length > 0 ||
    Object.keys(fieldErrors.parcel).length > 0;

  return { hasErrors, fieldErrors };
}

function sortQuotes(list) {
  return [...list].sort((a, b) => {
    const rateDiff = Number(a.rate_amount) - Number(b.rate_amount);
    if (rateDiff !== 0) return rateDiff;
    const daysDiff = Number(a.estimated_days) - Number(b.estimated_days);
    if (daysDiff !== 0) return daysDiff;
    return String(a.carrier_code).localeCompare(String(b.carrier_code));
  });
}

function quoteKey(quote) {
  return `${quote.carrier_code}::${quote.service_level}`;
}

export function ShipmentCreatePage() {
  const { id } = useParams();
  const isEditMode = Boolean(id);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();

  const canMutate = user && (user.role === "admin" || user.role === "operator");

  const [warehouses, setWarehouses] = useState([]);
  const [presets, setPresets] = useState([]);
  const [savedRecipients, setSavedRecipients] = useState([]);
  const [recipientSearch, setRecipientSearch] = useState("");
  const [selectedRecipientId, setSelectedRecipientId] = useState("");
  const [selectedPresetId, setSelectedPresetId] = useState("");

  const [originWarehouseId, setOriginWarehouseId] = useState("");
  const [fallbackOriginSnapshot, setFallbackOriginSnapshot] = useState(null);
  const [orderReference, setOrderReference] = useState("");
  const [recipient, setRecipient] = useState(EMPTY_RECIPIENT);
  const [parcel, setParcel] = useState(EMPTY_PARCEL);
  const [saveRecipient, setSaveRecipient] = useState(false);

  const [draftMeta, setDraftMeta] = useState(null);
  const [loadingPage, setLoadingPage] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [errors, setErrors] = useState({
    originWarehouseId: "",
    recipient: {},
    parcel: {},
  });
  const [rateError, setRateError] = useState("");
  const [submitError, setSubmitError] = useState("");

  const [rates, setRates] = useState([]);
  const [ratesRequested, setRatesRequested] = useState(false);
  const [quotingRates, setQuotingRates] = useState(false);
  const [selectedQuoteKey, setSelectedQuoteKey] = useState("");
  const [submittingMode, setSubmittingMode] = useState(null);

  const hasSearchedRef = useRef(false);
  const rateRequestIdRef = useRef(0);

  useEffect(() => {
    if (!canMutate) {
      setLoadingPage(false);
      return undefined;
    }

    let cancelled = false;
    setLoadingPage(true);
    setLoadError("");
    setWarehouses([]);
    setPresets([]);
    setSavedRecipients([]);
    setRecipientSearch("");
    hasSearchedRef.current = false;
    setSelectedRecipientId("");
    setSelectedPresetId("");
    setOriginWarehouseId("");
    setFallbackOriginSnapshot(null);
    setOrderReference("");
    setRecipient(EMPTY_RECIPIENT);
    setParcel(EMPTY_PARCEL);
    setSaveRecipient(false);
    setDraftMeta(null);
    setErrors({ originWarehouseId: "", recipient: {}, parcel: {} });
    setRateError("");
    setSubmitError("");
    rateRequestIdRef.current += 1;
    setQuotingRates(false);
    setRates([]);
    setRatesRequested(false);
    setSelectedQuoteKey("");
    setSubmittingMode(null);

    const requests = [
      apiFetch("/warehouses?active_only=true").catch((err) => {
        throw new Error(
          err?.message
            ? `Failed to load active origin warehouses: ${err.message}`
            : "Failed to load active origin warehouses."
        );
      }),
      apiFetch("/parcel-presets?active_only=true").catch(() => []),
      apiFetch("/recipient-addresses").catch(() => []),
    ];

    if (isEditMode) {
      requests.push(apiFetch(`/shipments/${id}`));
    }

    Promise.all(requests)
      .then(([whList, presetList, recipientList, shipmentData]) => {
        if (cancelled) return;
        const safeWarehouses = Array.isArray(whList) ? whList : [];
        const safePresets = Array.isArray(presetList) ? presetList : [];
        const safeRecipients = Array.isArray(recipientList) ? recipientList : [];

        setWarehouses(safeWarehouses);
        setPresets(safePresets);
        setSavedRecipients(safeRecipients);

        if (isEditMode && shipmentData?.id) {
          setDraftMeta({
            id: shipmentData.id,
            shipment_number: shipmentData.shipment_number,
            status: shipmentData.status,
          });
          setOriginWarehouseId(shipmentData.origin_warehouse_id || "");
          setFallbackOriginSnapshot(shipmentData.origin_snapshot || null);
          setOrderReference(shipmentData.order_reference || "");
          setRecipient(mapRecipientFromSnapshot(shipmentData.recipient_snapshot));
          setParcel({
            length_cm: shipmentData.length_cm != null ? String(shipmentData.length_cm) : "",
            width_cm: shipmentData.width_cm != null ? String(shipmentData.width_cm) : "",
            height_cm: shipmentData.height_cm != null ? String(shipmentData.height_cm) : "",
            weight_kg: shipmentData.weight_kg != null ? String(shipmentData.weight_kg) : "",
          });
        } else if (!isEditMode) {
          const defaultWarehouse =
            safeWarehouses.find((wh) => wh.is_default) || safeWarehouses[0] || null;
          if (defaultWarehouse) {
            setOriginWarehouseId(defaultWarehouse.id);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err?.message || "Failed to load shipment details.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPage(false);
      });

    return () => {
      cancelled = true;
      rateRequestIdRef.current += 1;
    };
  }, [canMutate, id, isEditMode]);

  useEffect(() => {
    if (!canMutate) return undefined;
    const trimmed = recipientSearch.trim();
    if (!hasSearchedRef.current && !trimmed) {
      return undefined;
    }
    hasSearchedRef.current = true;

    let cancelled = false;
    const timer = setTimeout(() => {
      const path = trimmed
        ? `/recipient-addresses?q=${encodeURIComponent(trimmed)}`
        : "/recipient-addresses";
      apiFetch(path)
        .then((list) => {
          if (!cancelled && Array.isArray(list)) {
            setSavedRecipients(list);
          }
        })
        .catch(() => {});
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [canMutate, recipientSearch]);

  const warehouseOptions = useMemo(() => {
    if (
      originWarehouseId &&
      fallbackOriginSnapshot &&
      !warehouses.some((wh) => wh.id === originWarehouseId)
    ) {
      return [
        {
          id: originWarehouseId,
          code: fallbackOriginSnapshot.code || "ORIGIN",
          name: fallbackOriginSnapshot.name || "Saved Origin Warehouse",
          city: fallbackOriginSnapshot.city || "",
          state: fallbackOriginSnapshot.state || "",
          address_line1: fallbackOriginSnapshot.address_line1 || "",
          postal_code: fallbackOriginSnapshot.postal_code || "",
          country: fallbackOriginSnapshot.country || "US",
        },
        ...warehouses,
      ];
    }
    return warehouses;
  }, [warehouses, originWarehouseId, fallbackOriginSnapshot]);

  const selectedWarehouse = useMemo(
    () => warehouseOptions.find((wh) => wh.id === originWarehouseId) || null,
    [warehouseOptions, originWarehouseId]
  );

  const selectedQuote = useMemo(
    () => rates.find((quote) => quoteKey(quote) === selectedQuoteKey) || null,
    [rates, selectedQuoteKey]
  );

  const nonDraftBlocked = Boolean(isEditMode && draftMeta?.status && draftMeta.status !== "draft");
  const formDisabled =
    loadingPage || submittingMode !== null || nonDraftBlocked || Boolean(loadError);

  const invalidateRates = () => {
    rateRequestIdRef.current += 1;
    setQuotingRates(false);
    setRates([]);
    setRatesRequested(false);
    setSelectedQuoteKey("");
    setRateError("");
  };

  const handleOriginChange = (nextWarehouseId) => {
    setOriginWarehouseId(nextWarehouseId);
    setErrors((prev) => ({ ...prev, originWarehouseId: "" }));
    setSubmitError("");
    invalidateRates();
  };

  const handleRecipientChange = (nextRecipient) => {
    const rateFieldChanged =
      nextRecipient.postal_code !== recipient.postal_code ||
      nextRecipient.country !== recipient.country ||
      nextRecipient.city !== recipient.city ||
      nextRecipient.state !== recipient.state;

    setRecipient(nextRecipient);
    setSelectedRecipientId("");
    setSubmitError("");
    setErrors((prev) => {
      const updatedRecipientErrors = { ...prev.recipient };
      for (const key of Object.keys(updatedRecipientErrors)) {
        if (nextRecipient[key] !== recipient[key]) {
          delete updatedRecipientErrors[key];
        }
      }
      return { ...prev, recipient: updatedRecipientErrors };
    });

    if (rateFieldChanged) {
      invalidateRates();
    }
  };

  const handleSavedRecipientPick = (addressId) => {
    setSelectedRecipientId(addressId);
    if (!addressId) return;
    const match = savedRecipients.find((item) => item.id === addressId);
    if (!match) return;

    setRecipient(mapRecipientFromSnapshot(match));
    setErrors((prev) => ({ ...prev, recipient: {} }));
    setSubmitError("");
    invalidateRates();
  };

  const handlePresetPick = (presetId) => {
    setSelectedPresetId(presetId);
    setSubmitError("");
    if (!presetId) return;

    const preset = presets.find((item) => item.id === presetId);
    if (!preset) return;

    setParcel({
      length_cm: String(preset.length_cm),
      width_cm: String(preset.width_cm),
      height_cm: String(preset.height_cm),
      weight_kg: String(preset.default_weight_kg),
    });
    setErrors((prev) => ({ ...prev, parcel: {} }));
    invalidateRates();
  };

  const handleParcelFieldChange = (fieldName, nextValue) => {
    setSelectedPresetId("");
    setParcel((prev) => ({ ...prev, [fieldName]: nextValue }));
    setSubmitError("");
    setErrors((prev) => {
      if (!prev.parcel[fieldName]) return prev;
      const nextParcelErrors = { ...prev.parcel };
      delete nextParcelErrors[fieldName];
      return { ...prev, parcel: nextParcelErrors };
    });
    invalidateRates();
  };

  const handleGetRates = async () => {
    const reqId = ++rateRequestIdRef.current;
    setSubmitError("");
    setRateError("");

    const { hasErrors, fieldErrors } = validateForm({
      originWarehouseId,
      recipient,
      parcel,
    });

    if (hasErrors) {
      setErrors(fieldErrors);
      setRateError(
        "Complete all required origin, recipient, and parcel fields before getting rates."
      );
      return;
    }

    setErrors(fieldErrors);
    setQuotingRates(true);
    try {
      const response = await apiFetch("/shipments/rates", {
        method: "POST",
        body: JSON.stringify({
          origin_warehouse_id: originWarehouseId,
          recipient: {
            postal_code: recipient.postal_code.trim(),
            country: recipient.country.trim().toUpperCase(),
            city: recipient.city.trim() || null,
            state: recipient.state.trim() || null,
          },
          parcel: {
            weight_kg: Number(parcel.weight_kg),
            length_cm: Number(parcel.length_cm),
            width_cm: Number(parcel.width_cm),
            height_cm: Number(parcel.height_cm),
          },
        }),
      });
      if (rateRequestIdRef.current !== reqId) return;
      const sorted = sortQuotes(Array.isArray(response) ? response : []);
      setRates(sorted);
      setRatesRequested(true);
      setSelectedQuoteKey("");
    } catch (err) {
      if (rateRequestIdRef.current !== reqId) return;
      setRateError(err?.message || "Failed to retrieve carrier rate quotes.");
    } finally {
      if (rateRequestIdRef.current === reqId) {
        setQuotingRates(false);
      }
    }
  };

  const buildBaseShipmentPayload = () => ({
    origin_warehouse_id: originWarehouseId,
    order_reference: orderReference.trim() || null,
    recipient: buildRecipientPayload(recipient),
    weight_kg: Number(parcel.weight_kg),
    length_cm: Number(parcel.length_cm),
    width_cm: Number(parcel.width_cm),
    height_cm: Number(parcel.height_cm),
  });

  const handleSaveDraft = async () => {
    setSubmitError("");
    setRateError("");

    const { hasErrors, fieldErrors } = validateForm({
      originWarehouseId,
      recipient,
      parcel,
    });
    setErrors(fieldErrors);
    if (hasErrors) {
      setSubmitError("Please fix the highlighted fields before saving the draft.");
      return;
    }

    setSubmittingMode("draft");
    try {
      const basePayload = buildBaseShipmentPayload();
      const result = isEditMode
        ? await apiFetch(`/shipments/${id}`, {
            method: "PATCH",
            body: JSON.stringify(basePayload),
          })
        : await apiFetch("/shipments", {
            method: "POST",
            body: JSON.stringify({
              ...basePayload,
              save_recipient: saveRecipient,
              book_now: false,
            }),
          });

      showToast(isEditMode ? "Draft shipment updated" : "Draft shipment saved", "success");
      navigate(`/shipments/${result?.id || id}`);
    } catch (err) {
      const msg = err?.message || "Failed to save draft shipment.";
      setSubmitError(msg);
      showToast(msg, "error");
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleBookAndLabel = async () => {
    setSubmitError("");
    setRateError("");

    const { hasErrors, fieldErrors } = validateForm({
      originWarehouseId,
      recipient,
      parcel,
    });
    setErrors(fieldErrors);

    if (!selectedQuote) {
      setRateError("Please get rates and select a carrier rate before booking.");
      return;
    }

    if (hasErrors) {
      setSubmitError("Please fix the highlighted fields before booking.");
      return;
    }

    setSubmittingMode("book");
    try {
      const basePayload = buildBaseShipmentPayload();

      let result;
      if (isEditMode) {
        await apiFetch(`/shipments/${id}`, {
          method: "PATCH",
          body: JSON.stringify(basePayload),
        });
        result = await apiFetch(`/shipments/${id}/book`, {
          method: "POST",
          body: JSON.stringify({
            carrier_code: selectedQuote.carrier_code,
            service_level: selectedQuote.service_level,
          }),
        });
      } else {
        result = await apiFetch("/shipments", {
          method: "POST",
          body: JSON.stringify({
            ...basePayload,
            save_recipient: saveRecipient,
            book_now: true,
            carrier_code: selectedQuote.carrier_code,
            service_level: selectedQuote.service_level,
          }),
        });
      }

      showToast("Shipment booked and label generated", "success");
      navigate(`/shipments/${result?.id || id}`);
    } catch (err) {
      const msg = err?.message || "Failed to book shipment.";
      setSubmitError(msg);
      showToast(msg, "error");
    } finally {
      setSubmittingMode(null);
    }
  };

  return (
    <RoleGuard
      roles={["admin", "operator"]}
      fallback={
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-900">
          <h1 className="text-lg font-semibold">Access Denied</h1>
          <p className="mt-1">
            You do not have permission to create or edit shipments. Contact an administrator to
            request operator access.
          </p>
          <Link
            to="/shipments"
            className="mt-4 inline-flex rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Back to Shipments
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-slate-500">
              <Link to="/shipments" className="hover:text-slate-800 hover:underline">
                ← Back to Shipments
              </Link>
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
              {isEditMode ? "Edit Shipment" : "Create Shipment"}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {isEditMode
                ? draftMeta?.shipment_number
                  ? `Update draft ${draftMeta.shipment_number}, compare carrier rates, and generate a label.`
                  : "Update draft shipment details before generating a shipping label."
                : "Configure origin warehouse, recipient address, and parcel dimensions to compare carrier rates."}
            </p>
          </div>
        </div>

        {loadError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            {loadError}
          </div>
        )}

        {nonDraftBlocked && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          >
            <span>
              Shipment {draftMeta?.shipment_number} has status &ldquo;{draftMeta?.status}&rdquo;
              and can no longer be edited.
            </span>
            <Link
              to={`/shipments/${id}`}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              View Shipment
            </Link>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left Column: Origin, Recipient, Parcel */}
          <div className="space-y-6 lg:col-span-7">
            {/* Origin Warehouse */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h2 className="text-base font-semibold text-slate-900">1. Origin Warehouse</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Ship-from fulfillment center used for carrier rating and label return address.
              </p>

              <div className="mt-4">
                <label
                  htmlFor="origin-warehouse"
                  className="block text-xs font-medium text-slate-700"
                >
                  Origin Warehouse
                  <span className="ml-0.5 text-rose-600" aria-hidden="true">
                    *
                  </span>
                </label>
                <select
                  id="origin-warehouse"
                  name="origin_warehouse_id"
                  value={originWarehouseId}
                  onChange={(e) => handleOriginChange(e.target.value)}
                  disabled={formDisabled}
                  aria-invalid={errors.originWarehouseId ? "true" : undefined}
                  className={CONTROL_CLASS}
                >
                  <option value="">Select an active warehouse...</option>
                  {warehouseOptions.map((wh) => (
                    <option key={wh.id} value={wh.id}>
                      {wh.code ? `${wh.code} — ${wh.name}` : wh.name}
                      {wh.is_default ? " (Default)" : ""}
                    </option>
                  ))}
                </select>
                {errors.originWarehouseId && (
                  <p className="mt-1 text-xs text-rose-600">{errors.originWarehouseId}</p>
                )}

                {selectedWarehouse && (
                  <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">{selectedWarehouse.name}</span>
                    {selectedWarehouse.address_line1 && (
                      <span>
                        {" "}
                        · {selectedWarehouse.address_line1}, {selectedWarehouse.city},{" "}
                        {selectedWarehouse.state} {selectedWarehouse.postal_code} (
                        {selectedWarehouse.country})
                      </span>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Recipient Address */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">2. Recipient Address</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Pick a saved address from your address book or enter a new destination.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="recipient-search"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Search Saved Addresses
                  </label>
                  <input
                    id="recipient-search"
                    type="search"
                    value={recipientSearch}
                    onChange={(e) => setRecipientSearch(e.target.value)}
                    disabled={formDisabled}
                    placeholder="Filter by name, city, or label..."
                    className={CONTROL_CLASS}
                  />
                </div>
                <div>
                  <label
                    htmlFor="saved-recipient-picker"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Saved Recipient
                  </label>
                  <select
                    id="saved-recipient-picker"
                    value={selectedRecipientId}
                    onChange={(e) => handleSavedRecipientPick(e.target.value)}
                    disabled={formDisabled}
                    className={CONTROL_CLASS}
                  >
                    <option value="">Select a saved address...</option>
                    {savedRecipients.map((addr) => (
                      <option key={addr.id} value={addr.id}>
                        {addr.label ? `${addr.label} — ` : ""}
                        {addr.contact_name} ({addr.city}, {addr.state})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <AddressForm
                value={recipient}
                onChange={handleRecipientChange}
                errors={errors.recipient}
                disabled={formDisabled}
              />

              {!isEditMode && (
                <div className="border-t border-slate-100 pt-3">
                  <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={saveRecipient}
                      onChange={(e) => setSaveRecipient(e.target.checked)}
                      disabled={formDisabled}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Save recipient to address book</span>
                  </label>
                </div>
              )}
            </section>

            {/* Parcel & Order Reference */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  3. Parcel Dimensions &amp; Reference
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Choose a standard box preset or enter custom parcel measurements.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="parcel-preset"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Parcel Preset
                  </label>
                  <select
                    id="parcel-preset"
                    value={selectedPresetId}
                    onChange={(e) => handlePresetPick(e.target.value)}
                    disabled={formDisabled}
                    className={CONTROL_CLASS}
                  >
                    <option value="">Custom dimensions</option>
                    {presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.name} ({preset.length_cm} × {preset.width_cm} × {preset.height_cm}{" "}
                        cm, {preset.default_weight_kg} kg)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="order-reference"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Order Reference
                  </label>
                  <input
                    id="order-reference"
                    name="order_reference"
                    type="text"
                    maxLength={80}
                    value={orderReference}
                    onChange={(e) => setOrderReference(e.target.value)}
                    disabled={formDisabled}
                    placeholder="Optional (e.g. ORD-1042)"
                    className={CONTROL_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {PARCEL_FIELDS.map((field) => {
                  const inputId = `parcel-${field.name}`;
                  const errorMsg = errors.parcel[field.name];
                  const errorId = `${inputId}-error`;
                  return (
                    <div key={field.name}>
                      <label
                        htmlFor={inputId}
                        className="block text-xs font-medium text-slate-700"
                      >
                        {field.label}
                        <span className="ml-0.5 text-rose-600" aria-hidden="true">
                          *
                        </span>
                      </label>
                      <input
                        id={inputId}
                        name={field.name}
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={parcel[field.name]}
                        onChange={(e) => handleParcelFieldChange(field.name, e.target.value)}
                        disabled={formDisabled}
                        placeholder={field.placeholder}
                        aria-invalid={errorMsg ? "true" : undefined}
                        aria-describedby={errorMsg ? errorId : undefined}
                        className={`${CONTROL_CLASS} ${
                          errorMsg
                            ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/20"
                            : ""
                        }`}
                      />
                      {errorMsg && (
                        <p id={errorId} className="mt-1 text-xs text-rose-600">
                          {errorMsg}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Right Column: Sticky Rate Shopping & Actions */}
          <aside className="lg:sticky lg:top-20 lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Carrier Rate Shopping
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Compare live rates sorted from lowest cost to highest.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleGetRates}
                  disabled={formDisabled || quotingRates}
                  className="shrink-0 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {quotingRates ? "Quoting..." : "Get Rates"}
                </button>
              </div>

              {rateError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
                >
                  {rateError}
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
                >
                  {submitError}
                </div>
              )}

              {rates.length > 0 ? (
                <div
                  role="radiogroup"
                  aria-label="Available carrier rates"
                  className="space-y-2.5"
                >
                  {rates.map((quote) => {
                    const key = quoteKey(quote);
                    const isSelected = key === selectedQuoteKey;
                    const etaDate = formatDeliveryDate(quote.estimated_delivery_at);
                    const daysLabel = `${quote.estimated_days} ${
                      Number(quote.estimated_days) === 1 ? "day" : "days"
                    }`;

                    return (
                      <label
                        key={key}
                        className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                          isSelected
                            ? "border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600"
                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="radio"
                            name="rate_quote"
                            value={key}
                            checked={isSelected}
                            onChange={() => {
                              setSelectedQuoteKey(key);
                              setRateError("");
                            }}
                            disabled={formDisabled}
                            className="mt-1 h-4 w-4 border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <CarrierBadge carrierCode={quote.carrier_code} />
                              <span className="text-sm font-semibold text-slate-900">
                                {quote.service_level}
                              </span>
                            </div>
                            <div className="mt-1 text-xs text-slate-600">
                              <span>Est. </span>
                              <span>{daysLabel}</span>
                              {etaDate ? <span> · Arrives {etaDate}</span> : null}
                            </div>
                          </div>
                        </div>

                        <div className="text-right font-semibold text-slate-900 tabular-nums">
                          {formatCurrency(quote.rate_amount, quote.currency)}
                        </div>
                      </label>
                    );
                  })}
                </div>
              ) : ratesRequested ? (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-600">
                  No carrier rates available. Verify at least one carrier is enabled in Settings.
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500">
                  Enter origin, recipient, and parcel details, then click{" "}
                  <span className="font-semibold text-slate-700">Get Rates</span> to view carrier
                  options.
                </div>
              )}

              <div className="space-y-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={handleBookAndLabel}
                  disabled={formDisabled || quotingRates}
                  className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submittingMode === "book"
                    ? "Booking & Generating Label..."
                    : "Book & Generate Label"}
                </button>

                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={formDisabled || quotingRates}
                  className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-2xs hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submittingMode === "draft"
                    ? "Saving Draft..."
                    : isEditMode
                      ? "Save Draft Changes"
                      : "Save as Draft"}
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </RoleGuard>
  );
}

export default ShipmentCreatePage;
