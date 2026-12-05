import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";
import { RoleGuard } from "../auth/RoleGuard";
import { ConfirmDialog } from "./ConfirmDialog";
import { useToast } from "./ToastProvider";
import {
  ALLOWED_DOCUMENT_ACCEPT,
  DOCUMENT_TYPES,
  extractFilename,
  formatBytes,
  formatDocumentType,
  validateDocumentFile,
} from "../utils/documents";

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

/** Shipment documents list, authenticated download, upload, and deletion panel. */
export function DocumentsPanel({ shipmentId }) {
  const { showToast } = useToast();
  const fileInputRef = useRef(null);

  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [documentType, setDocumentType] = useState(DOCUMENT_TYPES[0].value);
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploadError, setUploadError] = useState("");
  const [uploading, setUploading] = useState(false);

  const [downloadingId, setDownloadingId] = useState(null);
  const [docToDelete, setDocToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadDocuments = useCallback(async () => {
    if (!shipmentId) return;
    setLoading(true);
    setLoadError("");
    try {
      const list = await apiFetch(`/shipments/${shipmentId}/documents`);
      setDocuments(Array.isArray(list) ? list : []);
    } catch (err) {
      setLoadError(err?.message || "Failed to load shipment documents.");
    } finally {
      setLoading(false);
    }
  }, [shipmentId]);

  useEffect(() => {
    let cancelled = false;
    if (!shipmentId) {
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setLoadError("");
    apiFetch(`/shipments/${shipmentId}/documents`)
      .then((list) => {
        if (!cancelled) {
          setDocuments(Array.isArray(list) ? list : []);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err?.message || "Failed to load shipment documents.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [shipmentId]);

  const handleFileChange = (event) => {
    const file = event.target.files?.[0] || null;
    setSelectedFile(file);
    setUploadError("");
  };

  const handleUpload = async (event) => {
    event.preventDefault();
    const validationError = validateDocumentFile(selectedFile);
    if (validationError) {
      setUploadError(validationError);
      return;
    }

    setUploadError("");
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("document_type", documentType);

      const created = await apiFetch(`/shipments/${shipmentId}/documents`, {
        method: "POST",
        body: formData,
      });

      setDocuments((prev) => [...prev, created]);
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      showToast(`Uploaded ${created.file_name}`, "success");
    } catch (err) {
      const msg = err?.message || "Failed to upload document.";
      setUploadError(msg);
      showToast(msg, "error");
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (doc) => {
    if (!doc) return;
    setDownloadingId(doc.id);
    try {
      const response = await apiFetch(
        `/shipments/${shipmentId}/documents/${doc.id}/download`,
        { rawResponse: true }
      );
      const blob = await response.blob();
      const filename = extractFilename(response, doc.file_name || "document");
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
      showToast(err?.message || "Failed to download document", "error");
    } finally {
      setDownloadingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!docToDelete) return;
    setDeleting(true);
    try {
      await apiFetch(`/shipments/${shipmentId}/documents/${docToDelete.id}`, {
        method: "DELETE",
      });
      setDocuments((prev) => prev.filter((item) => item.id !== docToDelete.id));
      showToast(`Deleted ${docToDelete.file_name}`, "success");
      setDocToDelete(null);
    } catch (err) {
      showToast(err?.message || "Failed to delete document", "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Documents</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Shipping paperwork, commercial invoices, packing lists, and customs files.
          </p>
        </div>
        {!loading && !loadError && (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 tabular-nums">
            {documents.length} {documents.length === 1 ? "file" : "files"}
          </span>
        )}
      </div>

      <RoleGuard permission="documents:write">
        <form
          onSubmit={handleUpload}
          className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-4">
              <label
                htmlFor="doc-panel-type"
                className="block text-xs font-medium text-slate-700"
              >
                Document Type
              </label>
              <select
                id="doc-panel-type"
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
                disabled={uploading}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 shadow-2xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50"
              >
                {DOCUMENT_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-6">
              <label
                htmlFor="doc-panel-file"
                className="block text-xs font-medium text-slate-700"
              >
                Attach File (PDF, PNG, JPEG, TXT, CSV up to 10 MB)
              </label>
              <input
                ref={fileInputRef}
                id="doc-panel-file"
                type="file"
                accept={ALLOWED_DOCUMENT_ACCEPT}
                onChange={handleFileChange}
                disabled={uploading}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-50 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-indigo-700 hover:file:bg-indigo-100 disabled:opacity-50"
              />
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={uploading}
                className="w-full rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {uploading ? "Uploading..." : "Upload"}
              </button>
            </div>
          </div>

          {uploadError && (
            <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
              {uploadError}
            </p>
          )}
        </form>
      </RoleGuard>

      {loading ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-6 text-xs text-slate-600"
        >
          <span className="mr-2 h-3.5 w-3.5 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          Loading documents...
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={loadDocuments}
            className="rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      ) : documents.length === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
          No documents attached yet.
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-2.5">
                  Type
                </th>
                <th scope="col" className="px-4 py-2.5">
                  File Name
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Size
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Uploaded
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {documents.map((doc) => (
                <tr key={doc.id} className="hover:bg-slate-50/70">
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {formatDocumentType(doc.document_type)}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{doc.file_name}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-600 tabular-nums">
                    {formatBytes(doc.size_bytes)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-500 tabular-nums">
                    {formatDateTime(doc.created_at)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownload(doc)}
                        disabled={downloadingId === doc.id || deleting}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {downloadingId === doc.id ? "Downloading..." : "Download"}
                      </button>

                      <RoleGuard anyPermission={["documents:write", "shipments:delete"]}>
                        <button
                          type="button"
                          onClick={() => setDocToDelete(doc)}
                          disabled={deleting || downloadingId === doc.id}
                          className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                        >
                          Delete
                        </button>
                      </RoleGuard>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(docToDelete)}
        title="Delete Document"
        message={
          docToDelete
            ? `Are you sure you want to permanently delete "${docToDelete.file_name}"?`
            : ""
        }
        confirmLabel="Confirm Delete"
        cancelLabel="Cancel"
        danger
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!deleting) setDocToDelete(null);
        }}
      />
    </section>
  );
}

export default DocumentsPanel;
