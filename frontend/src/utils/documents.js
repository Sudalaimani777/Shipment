export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

export const ALLOWED_DOCUMENT_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "text/plain",
  "text/csv",
];

export const ALLOWED_DOCUMENT_ACCEPT =
  ".pdf,.png,.jpg,.jpeg,.txt,.csv,application/pdf,image/png,image/jpeg,text/plain,text/csv";

export const DOCUMENT_TYPES = [
  { value: "COMMERCIAL_INVOICE", label: "Commercial Invoice" },
  { value: "PACKING_LIST", label: "Packing List" },
  { value: "BOL", label: "Bill of Lading (BOL)" },
  { value: "CUSTOMS", label: "Customs" },
  { value: "OTHER", label: "Other" },
];

const DOCUMENT_TYPE_MAP = Object.fromEntries(
  DOCUMENT_TYPES.map((item) => [item.value, item.label])
);

/** Return a human-readable label for a backend document_type enum value. */
export function formatDocumentType(value) {
  if (!value) return "Other";
  const key = String(value).trim().toUpperCase();
  return DOCUMENT_TYPE_MAP[key] || key;
}

/** Validate a File object against non-empty, <= 10 MB, and allowed MIME types. */
export function validateDocumentFile(file) {
  if (!file) {
    return "Please select a file to upload.";
  }
  if (typeof file.size === "number" && file.size <= 0) {
    return "Selected file is empty.";
  }
  if (typeof file.size === "number" && file.size > MAX_DOCUMENT_BYTES) {
    return "File exceeds the 10 MB maximum size limit.";
  }
  const contentType = String(file.type || "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (!contentType || !ALLOWED_DOCUMENT_TYPES.includes(contentType)) {
    return "Unsupported file type. Allowed types: PDF, PNG, JPEG, TXT, CSV.";
  }
  return null;
}

/** Format a byte count into a human-readable B / KB / MB string. */
export function formatBytes(bytes) {
  const numeric = Number(bytes);
  if (bytes === null || bytes === undefined || Number.isNaN(numeric) || numeric < 0) {
    return "—";
  }
  if (numeric < 1024) {
    return `${numeric} B`;
  }
  if (numeric < 1024 * 1024) {
    return `${(numeric / 1024).toFixed(1)} KB`;
  }
  return `${(numeric / (1024 * 1024)).toFixed(1)} MB`;
}

/** Extract filename from a Response Content-Disposition header or return fallback. */
export function extractFilename(response, fallback) {
  const disposition = response?.headers?.get?.("content-disposition") || "";
  const match = disposition.match(/filename="?([^";]+)"?/i);
  return match?.[1] || fallback;
}
