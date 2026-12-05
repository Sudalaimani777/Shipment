import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiFetch } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { RoleGuard } from "../auth/RoleGuard";
import { AddressForm } from "../components/AddressForm";
import { CarrierBadge } from "../components/CarrierBadge";
import { useToast } from "../components/ToastProvider";
import {
  ALLOWED_DOCUMENT_ACCEPT,
  DOCUMENT_TYPES,
  formatBytes,
  formatDocumentType,
  validateDocumentFile,
} from "../utils/documents";

const CONTROL_CLASS =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";

const DRAFT_STORAGE_KEY = "sp_shipment_create_draft";

const SHIPMENT_TYPES = ["PARCEL", "FREIGHT", "LTL", "FTL"];
const TRANSPORT_MODES = ["ROAD", "AIR", "SEA", "RAIL"];
const PRIORITIES = ["STANDARD", "EXPRESS", "URGENT"];

const EMPTY_CHARGES = {
  base_charge: "0.00",
  fuel_surcharge: "0.00",
  insurance_fee: "0.00",
  tax_amount: "0.00",
};

const CHARGE_FIELDS = [
  { name: "base_charge", label: "Base Charge ($)" },
  { name: "fuel_surcharge", label: "Fuel Surcharge ($)" },
  { name: "insurance_fee", label: "Insurance Fee ($)" },
  { name: "tax_amount", label: "Tax Amount ($)" },
];

const INITIAL_ERRORS = {
  originWarehouseId: "",
  recipient: {},
  parcel: {},
  charges: {},
  packagesCount: "",
  deliveryDate: "",
};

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

function validateForm({
  originWarehouseId,
  recipient,
  parcel,
  packagesCount,
  shipmentDate,
  deliveryDate,
  charges,
}) {
  const fieldErrors = {
    originWarehouseId: "",
    recipient: {},
    parcel: {},
    charges: {},
    packagesCount: "",
    deliveryDate: "",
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

  const pkgNum = Number(packagesCount);
  if (!Number.isInteger(pkgNum) || pkgNum < 1) {
    fieldErrors.packagesCount = "Packages count must be at least 1.";
  }

  if (shipmentDate && deliveryDate && deliveryDate < shipmentDate) {
    fieldErrors.deliveryDate = "Delivery date must be on or after shipment date.";
  }

  for (const field of CHARGE_FIELDS) {
    const raw = charges?.[field.name];
    const val = raw === "" || raw === null || raw === undefined ? 0 : Number(raw);
    if (!Number.isFinite(val) || val < 0) {
      fieldErrors.charges[field.name] = "Must be 0 or greater.";
    }
  }

  const hasErrors =
    Boolean(fieldErrors.originWarehouseId) ||
    Boolean(fieldErrors.packagesCount) ||
    Boolean(fieldErrors.deliveryDate) ||
    Object.keys(fieldErrors.recipient).length > 0 ||
    Object.keys(fieldErrors.parcel).length > 0 ||
    Object.keys(fieldErrors.charges).length > 0;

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
  const { hasPermission } = useAuth();
  const { showToast } = useToast();

  const canMutate = hasPermission("shipments:write");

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

  const [shipmentType, setShipmentType] = useState("PARCEL");
  const [mode, setMode] = useState("ROAD");
  const [priority, setPriority] = useState("STANDARD");
  const [packagesCount, setPackagesCount] = useState("1");
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [shipmentDate, setShipmentDate] = useState("");
  const [deliveryDate, setDeliveryDate] = useState("");
  const [charges, setCharges] = useState(EMPTY_CHARGES);

  const [previewNumbers, setPreviewNumbers] = useState(null);
  const [restoredLocalDraft, setRestoredLocalDraft] = useState(false);
  const [draftDirty, setDraftDirty] = useState(false);
  const [reviewMode, setReviewMode] = useState(null);

  const [draftMeta, setDraftMeta] = useState(null);
  const [loadingPage, setLoadingPage] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [errors, setErrors] = useState(INITIAL_ERRORS);
  const [rateError, setRateError] = useState("");
  const [submitError, setSubmitError] = useState("");

  const [rates, setRates] = useState([]);
  const [ratesRequested, setRatesRequested] = useState(false);
  const [quotingRates, setQuotingRates] = useState(false);
  const [selectedQuoteKey, setSelectedQuoteKey] = useState("");
  const [submittingMode, setSubmittingMode] = useState(null);
  const [queuedDocuments, setQueuedDocuments] = useState([]);
  const [docTypeToQueue, setDocTypeToQueue] = useState(DOCUMENT_TYPES[0].value);
  const [docQueueError, setDocQueueError] = useState("");

  const hasSearchedRef = useRef(false);
  const rateRequestIdRef = useRef(0);
  const draftHydratedRef = useRef(false);
  const docFileInputRef = useRef(null);

  useEffect(() => {
    if (!canMutate) {
      setLoadingPage(false);
      return undefined;
    }

    let cancelled = false;
    draftHydratedRef.current = false;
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
    setShipmentType("PARCEL");
    setMode("ROAD");
    setPriority("STANDARD");
    setPackagesCount("1");
    setDriverName("");
    setDriverPhone("");
    setShipmentDate("");
    setDeliveryDate("");
    setCharges(EMPTY_CHARGES);
    setPreviewNumbers(null);
    setRestoredLocalDraft(false);
    setDraftDirty(false);
    setReviewMode(null);
    setDraftMeta(null);
    setErrors(INITIAL_ERRORS);
    setRateError("");
    setSubmitError("");
    rateRequestIdRef.current += 1;
    setQuotingRates(false);
    setRates([]);
    setRatesRequested(false);
    setSelectedQuoteKey("");
    setSubmittingMode(null);
    setQueuedDocuments([]);
    setDocTypeToQueue(DOCUMENT_TYPES[0].value);
    setDocQueueError("");
    if (docFileInputRef.current) {
      docFileInputRef.current.value = "";
    }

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
    } else {
      requests.push(apiFetch("/shipments/new-numbers").catch(() => null));
    }

    Promise.all(requests)
      .then(([whList, presetList, recipientList, fourthResult]) => {
        if (cancelled) return;
        const safeWarehouses = Array.isArray(whList) ? whList : [];
        const safePresets = Array.isArray(presetList) ? presetList : [];
        const safeRecipients = Array.isArray(recipientList) ? recipientList : [];

        setWarehouses(safeWarehouses);
        setPresets(safePresets);
        setSavedRecipients(safeRecipients);

        if (isEditMode && fourthResult?.id) {
          const shipmentData = fourthResult;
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
          setShipmentType(shipmentData.shipment_type || "PARCEL");
          setMode(shipmentData.mode || "ROAD");
          setPriority(shipmentData.priority || "STANDARD");
          setPackagesCount(
            shipmentData.packages_count != null ? String(shipmentData.packages_count) : "1"
          );
          setDriverName(shipmentData.driver_name || "");
          setDriverPhone(shipmentData.driver_phone || "");
          setShipmentDate(
            shipmentData.shipment_date ? String(shipmentData.shipment_date).slice(0, 10) : ""
          );
          setDeliveryDate(
            shipmentData.delivery_date ? String(shipmentData.delivery_date).slice(0, 10) : ""
          );
          setCharges({
            base_charge:
              shipmentData.base_charge != null ? String(shipmentData.base_charge) : "0.00",
            fuel_surcharge:
              shipmentData.fuel_surcharge != null ? String(shipmentData.fuel_surcharge) : "0.00",
            insurance_fee:
              shipmentData.insurance_fee != null ? String(shipmentData.insurance_fee) : "0.00",
            tax_amount:
              shipmentData.tax_amount != null ? String(shipmentData.tax_amount) : "0.00",
          });
        } else if (!isEditMode) {
          if (fourthResult?.shipment_number) {
            setPreviewNumbers(fourthResult);
          }

          let parsedDraft = null;
          try {
            const rawDraft = localStorage.getItem(DRAFT_STORAGE_KEY);
            if (rawDraft) {
              const candidate = JSON.parse(rawDraft);
              if (candidate && typeof candidate === "object") {
                parsedDraft = candidate;
              }
            }
          } catch {
            parsedDraft = null;
          }

          const defaultWarehouse =
            safeWarehouses.find((wh) => wh.is_default) || safeWarehouses[0] || null;

          if (parsedDraft) {
            const draftWhId = parsedDraft.originWarehouseId;
            setOriginWarehouseId(
              draftWhId || (defaultWarehouse ? defaultWarehouse.id : "")
            );
            setOrderReference(parsedDraft.orderReference || "");
            setRecipient({
              ...EMPTY_RECIPIENT,
              ...(parsedDraft.recipient && typeof parsedDraft.recipient === "object"
                ? parsedDraft.recipient
                : {}),
            });
            setParcel({
              ...EMPTY_PARCEL,
              ...(parsedDraft.parcel && typeof parsedDraft.parcel === "object"
                ? parsedDraft.parcel
                : {}),
            });
            setSaveRecipient(Boolean(parsedDraft.saveRecipient));
            setShipmentType(parsedDraft.shipmentType || "PARCEL");
            setMode(parsedDraft.mode || "ROAD");
            setPriority(parsedDraft.priority || "STANDARD");
            setPackagesCount(
              parsedDraft.packagesCount != null ? String(parsedDraft.packagesCount) : "1"
            );
            setDriverName(parsedDraft.driverName || "");
            setDriverPhone(parsedDraft.driverPhone || "");
            setShipmentDate(parsedDraft.shipmentDate || "");
            setDeliveryDate(parsedDraft.deliveryDate || "");
            setCharges({
              base_charge:
                parsedDraft.baseCharge ?? parsedDraft.charges?.base_charge ?? "0.00",
              fuel_surcharge:
                parsedDraft.fuelSurcharge ?? parsedDraft.charges?.fuel_surcharge ?? "0.00",
              insurance_fee:
                parsedDraft.insuranceFee ?? parsedDraft.charges?.insurance_fee ?? "0.00",
              tax_amount:
                parsedDraft.taxAmount ?? parsedDraft.charges?.tax_amount ?? "0.00",
            });
            setRestoredLocalDraft(true);
          } else if (defaultWarehouse) {
            setOriginWarehouseId(defaultWarehouse.id);
          }

          draftHydratedRef.current = true;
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

  useEffect(() => {
    if (isEditMode || !canMutate || loadingPage || !draftHydratedRef.current || !draftDirty) {
      return;
    }
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          originWarehouseId,
          orderReference,
          recipient,
          parcel,
          saveRecipient,
          shipmentType,
          mode,
          priority,
          packagesCount,
          driverName,
          driverPhone,
          shipmentDate,
          deliveryDate,
          baseCharge: charges.base_charge,
          fuelSurcharge: charges.fuel_surcharge,
          insuranceFee: charges.insurance_fee,
          taxAmount: charges.tax_amount,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [
    isEditMode,
    canMutate,
    loadingPage,
    draftDirty,
    originWarehouseId,
    orderReference,
    recipient,
    parcel,
    saveRecipient,
    shipmentType,
    mode,
    priority,
    packagesCount,
    driverName,
    driverPhone,
    shipmentDate,
    deliveryDate,
    charges,
  ]);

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

  const liveVolumetricWeightKg = useMemo(() => {
    const l = Number(parcel.length_cm);
    const w = Number(parcel.width_cm);
    const h = Number(parcel.height_cm);
    const count = Number.parseInt(packagesCount, 10);
    if (!Number.isFinite(l) || !Number.isFinite(w) || !Number.isFinite(h) || l <= 0 || w <= 0 || h <= 0) {
      return 0;
    }
    const pkgCount = Number.isFinite(count) && count >= 1 ? count : 1;
    return ((l * w * h) / 5000) * pkgCount;
  }, [parcel.length_cm, parcel.width_cm, parcel.height_cm, packagesCount]);

  const liveChargesSummary = useMemo(() => {
    const base = Math.max(0, Number(charges.base_charge) || 0);
    const fuel = Math.max(0, Number(charges.fuel_surcharge) || 0);
    const insurance = Math.max(0, Number(charges.insurance_fee) || 0);
    const tax = Math.max(0, Number(charges.tax_amount) || 0);
    const subtotal = base + fuel + insurance;
    const rateFallback = selectedQuote ? Math.max(0, Number(selectedQuote.rate_amount) || 0) : 0;
    const total = subtotal > 0 || tax > 0 ? subtotal + tax : rateFallback;
    return { subtotal, tax, total };
  }, [charges, selectedQuote]);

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

  const markDraftDirty = () => {
    if (!isEditMode && draftHydratedRef.current) {
      setDraftDirty(true);
    }
  };

  const clearLocalDraft = () => {
    if (isEditMode) return;
    draftHydratedRef.current = false;
    setDraftDirty(false);
    setRestoredLocalDraft(false);
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const handleDiscardLocalDraft = () => {
    if (isEditMode) return;
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setRestoredLocalDraft(false);
    setDraftDirty(false);
    const defaultWarehouse =
      warehouses.find((wh) => wh.is_default) || warehouses[0] || null;
    setOriginWarehouseId(defaultWarehouse ? defaultWarehouse.id : "");
    setOrderReference("");
    setSelectedRecipientId("");
    setSelectedPresetId("");
    setRecipient(EMPTY_RECIPIENT);
    setParcel(EMPTY_PARCEL);
    setSaveRecipient(false);
    setShipmentType("PARCEL");
    setMode("ROAD");
    setPriority("STANDARD");
    setPackagesCount("1");
    setDriverName("");
    setDriverPhone("");
    setShipmentDate("");
    setDeliveryDate("");
    setCharges(EMPTY_CHARGES);
    setErrors(INITIAL_ERRORS);
    setSubmitError("");
    setQueuedDocuments([]);
    setDocTypeToQueue(DOCUMENT_TYPES[0].value);
    setDocQueueError("");
    if (docFileInputRef.current) {
      docFileInputRef.current.value = "";
    }
    invalidateRates();
  };

  const handleQueueDocumentFiles = (event) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    const invalidMessages = [];
    const validItems = [];
    for (const file of files) {
      const err = validateDocumentFile(file);
      if (err) {
        invalidMessages.push(`${file.name}: ${err}`);
      } else {
        validItems.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          file,
          documentType: docTypeToQueue,
        });
      }
    }

    if (validItems.length > 0) {
      setQueuedDocuments((prev) => [...prev, ...validItems]);
    }
    setDocQueueError(invalidMessages.join(" "));
    if (docFileInputRef.current) {
      docFileInputRef.current.value = "";
    }
  };

  const handleRemoveQueuedDocument = (itemId) => {
    setQueuedDocuments((prev) => prev.filter((item) => item.id !== itemId));
  };

  const handleOriginChange = (nextWarehouseId) => {
    setOriginWarehouseId(nextWarehouseId);
    setErrors((prev) => ({ ...prev, originWarehouseId: "" }));
    setSubmitError("");
    markDraftDirty();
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
    markDraftDirty();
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
    markDraftDirty();
    invalidateRates();
  };

  const handlePresetPick = (presetId) => {
    setSelectedPresetId(presetId);
    setSubmitError("");
    markDraftDirty();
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
    markDraftDirty();
    setErrors((prev) => {
      if (!prev.parcel[fieldName]) return prev;
      const nextParcelErrors = { ...prev.parcel };
      delete nextParcelErrors[fieldName];
      return { ...prev, parcel: nextParcelErrors };
    });
    invalidateRates();
  };

  const handleChargeFieldChange = (fieldName, nextValue) => {
    setCharges((prev) => ({ ...prev, [fieldName]: nextValue }));
    setSubmitError("");
    markDraftDirty();
    setErrors((prev) => {
      if (!prev.charges?.[fieldName]) return prev;
      const nextChargeErrors = { ...prev.charges };
      delete nextChargeErrors[fieldName];
      return { ...prev, charges: nextChargeErrors };
    });
  };

  const handleGetRates = async () => {
    const reqId = ++rateRequestIdRef.current;
    setSubmitError("");
    setRateError("");

    const { hasErrors, fieldErrors } = validateForm({
      originWarehouseId,
      recipient,
      parcel,
      packagesCount,
      shipmentDate,
      deliveryDate,
      charges,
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
    shipment_type: shipmentType,
    mode,
    priority,
    packages_count: Number.parseInt(packagesCount, 10) || 1,
    driver_name: driverName.trim() || null,
    driver_phone: driverPhone.trim() || null,
    shipment_date: shipmentDate || null,
    delivery_date: deliveryDate || null,
    base_charge: Number(charges.base_charge || 0),
    fuel_surcharge: Number(charges.fuel_surcharge || 0),
    insurance_fee: Number(charges.insurance_fee || 0),
    tax_amount: Number(charges.tax_amount || 0),
  });

  const handleSaveDraft = () => {
    setSubmitError("");
    setRateError("");

    const { hasErrors, fieldErrors } = validateForm({
      originWarehouseId,
      recipient,
      parcel,
      packagesCount,
      shipmentDate,
      deliveryDate,
      charges,
    });
    setErrors(fieldErrors);
    if (hasErrors) {
      setSubmitError("Please fix the highlighted fields before saving the draft.");
      return;
    }

    setReviewMode("draft");
  };

  const handleBookAndLabel = () => {
    setSubmitError("");
    setRateError("");

    const { hasErrors, fieldErrors } = validateForm({
      originWarehouseId,
      recipient,
      parcel,
      packagesCount,
      shipmentDate,
      deliveryDate,
      charges,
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

    setReviewMode("book");
  };

  const uploadQueuedDocuments = async (shipmentId, queue) => {
    const failedFiles = [];
    for (const item of queue) {
      const formData = new FormData();
      formData.append("file", item.file);
      formData.append("document_type", item.documentType);
      try {
        await apiFetch(`/shipments/${shipmentId}/documents`, {
          method: "POST",
          body: formData,
        });
      } catch {
        failedFiles.push(item.file.name);
      }
    }
    return failedFiles;
  };

  const finalizeShipmentSave = async (savedId, successMessage) => {
    clearLocalDraft();
    const failedFiles =
      queuedDocuments.length > 0
        ? await uploadQueuedDocuments(savedId, queuedDocuments)
        : [];
    setReviewMode(null);
    setQueuedDocuments([]);
    if (failedFiles.length > 0) {
      showToast(
        `Shipment saved, but failed to upload: ${failedFiles.join(", ")}`,
        "warning"
      );
    } else {
      showToast(successMessage, "success");
    }
    navigate(`/shipments/${savedId}`);
  };

  const executeDraftSubmit = async () => {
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

      await finalizeShipmentSave(
        result?.id || id,
        isEditMode ? "Draft shipment updated" : "Draft shipment saved"
      );
    } catch (err) {
      const msg = err?.message || "Failed to save draft shipment.";
      setSubmitError(msg);
      setReviewMode(null);
      showToast(msg, "error");
    } finally {
      setSubmittingMode(null);
    }
  };

  const executeBookSubmit = async () => {
    if (!selectedQuote) return;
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

      await finalizeShipmentSave(
        result?.id || id,
        "Shipment booked and label generated"
      );
    } catch (err) {
      const msg = err?.message || "Failed to book shipment.";
      setSubmitError(msg);
      setReviewMode(null);
      showToast(msg, "error");
    } finally {
      setSubmittingMode(null);
    }
  };

  return (
    <RoleGuard
      permission="shipments:write"
      fallback={
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-900">
          <h1 className="text-lg font-semibold">Access Denied</h1>
          <p className="mt-1">
            You do not have permission to create or edit shipments. Contact an administrator to
            request write access.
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
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
                {isEditMode ? "Edit Shipment" : "Create Shipment"}
              </h1>
              {!isEditMode && previewNumbers?.shipment_number && (
                <span className="mt-1 inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                  Next #: {previewNumbers.shipment_number}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {isEditMode
                ? draftMeta?.shipment_number
                  ? `Update draft ${draftMeta.shipment_number}, compare carrier rates, and generate a label.`
                  : "Update draft shipment details before generating a shipping label."
                : "Configure origin warehouse, recipient address, and parcel dimensions to compare carrier rates."}
            </p>
          </div>
        </div>

        {!isEditMode && restoredLocalDraft && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
            <span>Restored saved local draft from your browser.</span>
            <button
              type="button"
              onClick={handleDiscardLocalDraft}
              className="rounded-lg border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
            >
              Discard Local Draft
            </button>
          </div>
        )}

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
                      onChange={(e) => {
                        setSaveRecipient(e.target.checked);
                        markDraftDirty();
                      }}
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
                    onChange={(e) => {
                      setOrderReference(e.target.value);
                      markDraftDirty();
                    }}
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

              <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4">
                <div>
                  <label htmlFor="shipment-type" className="block text-xs font-medium text-slate-700">
                    Shipment Type
                  </label>
                  <select
                    id="shipment-type"
                    name="shipment_type"
                    value={shipmentType}
                    onChange={(e) => {
                      setShipmentType(e.target.value);
                      markDraftDirty();
                    }}
                    disabled={formDisabled}
                    className={CONTROL_CLASS}
                  >
                    {SHIPMENT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="transport-mode" className="block text-xs font-medium text-slate-700">
                    Transport Mode
                  </label>
                  <select
                    id="transport-mode"
                    name="mode"
                    value={mode}
                    onChange={(e) => {
                      setMode(e.target.value);
                      markDraftDirty();
                    }}
                    disabled={formDisabled}
                    className={CONTROL_CLASS}
                  >
                    {TRANSPORT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="shipment-priority" className="block text-xs font-medium text-slate-700">
                    Priority
                  </label>
                  <select
                    id="shipment-priority"
                    name="priority"
                    value={priority}
                    onChange={(e) => {
                      setPriority(e.target.value);
                      markDraftDirty();
                    }}
                    disabled={formDisabled}
                    className={CONTROL_CLASS}
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="packages-count" className="block text-xs font-medium text-slate-700">
                    Packages Count
                  </label>
                  <input
                    id="packages-count"
                    name="packages_count"
                    type="number"
                    min="1"
                    step="1"
                    value={packagesCount}
                    onChange={(e) => {
                      setPackagesCount(e.target.value);
                      markDraftDirty();
                      setErrors((prev) => ({ ...prev, packagesCount: "" }));
                    }}
                    disabled={formDisabled}
                    className={CONTROL_CLASS}
                  />
                  {errors.packagesCount && (
                    <p className="mt-1 text-xs text-rose-600">{errors.packagesCount}</p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                <span className="font-medium text-slate-600">
                  Live Volumetric Weight ((L × W × H) / 5000 × packages)
                </span>
                <span
                  data-testid="live-volumetric-weight"
                  className="font-semibold text-slate-900 tabular-nums"
                >
                  {liveVolumetricWeightKg.toFixed(2)} kg
                </span>
              </div>
            </section>

            {/* Driver, Dates & Charges */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  4. Logistics, Schedule &amp; Charges
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Optional driver assignment, planned schedule, and itemized freight charges.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="driver-name" className="block text-xs font-medium text-slate-700">
                    Driver Name
                  </label>
                  <input
                    id="driver-name"
                    name="driver_name"
                    type="text"
                    maxLength={120}
                    value={driverName}
                    onChange={(e) => {
                      setDriverName(e.target.value);
                      markDraftDirty();
                    }}
                    disabled={formDisabled}
                    placeholder="Optional driver name"
                    className={CONTROL_CLASS}
                  />
                </div>

                <div>
                  <label htmlFor="driver-phone" className="block text-xs font-medium text-slate-700">
                    Driver Phone
                  </label>
                  <input
                    id="driver-phone"
                    name="driver_phone"
                    type="text"
                    maxLength={40}
                    value={driverPhone}
                    onChange={(e) => {
                      setDriverPhone(e.target.value);
                      markDraftDirty();
                    }}
                    disabled={formDisabled}
                    placeholder="Optional driver phone"
                    className={CONTROL_CLASS}
                  />
                </div>

                <div>
                  <label htmlFor="shipment-date" className="block text-xs font-medium text-slate-700">
                    Shipment Date
                  </label>
                  <input
                    id="shipment-date"
                    name="shipment_date"
                    type="date"
                    value={shipmentDate}
                    onChange={(e) => {
                      setShipmentDate(e.target.value);
                      markDraftDirty();
                      setErrors((prev) => ({ ...prev, deliveryDate: "" }));
                    }}
                    disabled={formDisabled}
                    className={CONTROL_CLASS}
                  />
                </div>

                <div>
                  <label htmlFor="delivery-date" className="block text-xs font-medium text-slate-700">
                    Delivery Date
                  </label>
                  <input
                    id="delivery-date"
                    name="delivery_date"
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => {
                      setDeliveryDate(e.target.value);
                      markDraftDirty();
                      setErrors((prev) => ({ ...prev, deliveryDate: "" }));
                    }}
                    disabled={formDisabled}
                    aria-invalid={errors.deliveryDate ? "true" : undefined}
                    className={CONTROL_CLASS}
                  />
                  {errors.deliveryDate && (
                    <p className="mt-1 text-xs text-rose-600">{errors.deliveryDate}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {CHARGE_FIELDS.map((field) => {
                  const inputId = `charge-${field.name}`;
                  const errorMsg = errors.charges?.[field.name];
                  return (
                    <div key={field.name}>
                      <label htmlFor={inputId} className="block text-xs font-medium text-slate-700">
                        {field.label}
                      </label>
                      <input
                        id={inputId}
                        name={field.name}
                        type="number"
                        step="0.01"
                        min="0"
                        value={charges[field.name]}
                        onChange={(e) => handleChargeFieldChange(field.name, e.target.value)}
                        disabled={formDisabled}
                        className={CONTROL_CLASS}
                      />
                      {errorMsg && <p className="mt-1 text-xs text-rose-600">{errorMsg}</p>}
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-600">Subtotal Charges</span>
                  <span
                    data-testid="live-subtotal-charges"
                    className="font-semibold text-slate-900 tabular-nums"
                  >
                    {formatCurrency(liveChargesSummary.subtotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-600">Total Charges</span>
                  <span
                    data-testid="live-total-charges"
                    className="font-semibold text-indigo-700 tabular-nums"
                  >
                    {formatCurrency(liveChargesSummary.total)}
                  </span>
                </div>
              </div>
            </section>

            {/* Supporting Documents */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  5. Supporting Documents
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Optional shipping documents (PDF, PNG, JPEG, TXT, CSV up to 10 MB each) uploaded
                  after saving.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="supporting-doc-type"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Supporting Document Type
                  </label>
                  <select
                    id="supporting-doc-type"
                    value={docTypeToQueue}
                    onChange={(e) => setDocTypeToQueue(e.target.value)}
                    disabled={formDisabled}
                    className={CONTROL_CLASS}
                  >
                    {DOCUMENT_TYPES.map((type) => (
                      <option key={type.value} value={type.value}>
                        {type.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="supporting-doc-file"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Supporting Document File
                  </label>
                  <input
                    ref={docFileInputRef}
                    id="supporting-doc-file"
                    type="file"
                    multiple
                    accept={ALLOWED_DOCUMENT_ACCEPT}
                    onChange={handleQueueDocumentFiles}
                    disabled={formDisabled}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-50 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-indigo-700 hover:file:bg-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-50"
                  />
                </div>
              </div>

              {docQueueError && (
                <p role="alert" className="text-xs font-medium text-rose-600">
                  {docQueueError}
                </p>
              )}

              {queuedDocuments.length > 0 && (
                <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-slate-50">
                  {queuedDocuments.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center rounded bg-slate-200/70 px-2 py-0.5 font-medium text-slate-700">
                          {formatDocumentType(item.documentType)}
                        </span>
                        <span className="font-medium text-slate-900">{item.file.name}</span>
                        <span className="text-slate-500 tabular-nums">
                          ({formatBytes(item.file.size)})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveQueuedDocument(item.id)}
                        disabled={formDisabled}
                        aria-label={`Remove ${item.file.name}`}
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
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

      {reviewMode !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          onClick={() => {
            if (submittingMode === null) setReviewMode(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="review-submit-title"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h2 id="review-submit-title" className="text-lg font-semibold text-slate-900">
              Review &amp; Submit
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {reviewMode === "book"
                ? "Confirm shipment details and carrier selection before booking."
                : "Confirm shipment details before saving draft."}
            </p>

            <dl className="mt-4 space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500">Origin</dt>
                <dd className="text-right font-medium text-slate-900">
                  {selectedWarehouse
                    ? `${selectedWarehouse.name}${selectedWarehouse.code ? ` (${selectedWarehouse.code})` : ""}`
                    : "—"}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500">Recipient</dt>
                <dd className="text-right font-medium text-slate-900">
                  {recipient.contact_name} · {recipient.city}, {recipient.state}{" "}
                  {recipient.postal_code}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500">Classification</dt>
                <dd className="text-right text-slate-800">
                  {shipmentType} · {mode} · {priority}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500">Parcel &amp; Volumetric</dt>
                <dd className="text-right text-slate-800 tabular-nums">
                  {packagesCount} pkg · {parcel.length_cm} × {parcel.width_cm} × {parcel.height_cm}{" "}
                  cm · {parcel.weight_kg} kg ({liveVolumetricWeightKg.toFixed(2)} kg vol.)
                </dd>
              </div>
              {reviewMode === "book" && selectedQuote && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500">Carrier Rate</dt>
                  <dd className="text-right font-semibold text-slate-900">
                    {selectedQuote.service_level} (
                    {formatCurrency(selectedQuote.rate_amount, selectedQuote.currency)})
                  </dd>
                </div>
              )}
              <div className="flex items-start justify-between gap-3 border-t border-slate-200 pt-2">
                <dt className="text-slate-500">Charges (Subtotal / Total)</dt>
                <dd className="text-right font-semibold text-slate-900 tabular-nums">
                  {formatCurrency(liveChargesSummary.subtotal)} /{" "}
                  {formatCurrency(liveChargesSummary.total)}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 border-t border-slate-200 pt-2">
                <dt className="text-slate-500">Supporting Documents</dt>
                <dd className="text-right text-slate-800">
                  {queuedDocuments.length === 0 ? (
                    "None"
                  ) : (
                    <ul className="space-y-0.5">
                      {queuedDocuments.map((item) => (
                        <li key={item.id}>
                          {item.file.name}{" "}
                          <span className="text-xs text-slate-500">
                            ({formatDocumentType(item.documentType)})
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </dd>
              </div>
            </dl>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={submittingMode !== null}
                onClick={() => setReviewMode(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Back to Edit
              </button>
              <button
                type="button"
                disabled={submittingMode !== null}
                onClick={reviewMode === "book" ? executeBookSubmit : executeDraftSubmit}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50"
              >
                {submittingMode !== null ? "Submitting..." : "Confirm & Submit"}
              </button>
            </div>
          </div>
        </div>
      )}
    </RoleGuard>
  );
}

export default ShipmentCreatePage;
