const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api/v1";

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredToken() {
  return localStorage.getItem("sp_token");
}

export function setStoredToken(token) {
  if (token) localStorage.setItem("sp_token", token);
  else localStorage.removeItem("sp_token");
}

export async function apiFetch(path, options = {}) {
  const { rawResponse = false, headers = {}, ...rest } = options;
  const token = getStoredToken();
  const mergedHeaders = {
    ...(rest.body && !(rest.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  };

  const response = await fetch(`${API_BASE}${path}`, { ...rest, headers: mergedHeaders });

  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const err = payload?.error;
    if (response.status === 401 && typeof window !== "undefined") {
      setStoredToken(null);
      window.dispatchEvent(new CustomEvent("sp:unauthorized"));
    }
    throw new ApiError(
      response.status,
      err?.code || "HTTP_ERROR",
      err?.message || `Request failed with status ${response.status}`,
      err?.details ?? null
    );
  }

  if (rawResponse) return response;
  if (response.status === 204) return null;
  return response.json();
}
