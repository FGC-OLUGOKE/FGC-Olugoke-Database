
// Use the same-origin Django route by default.
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL?.trim() || "/api";
const TOKEN_KEY = "fgcAuthToken";
const pendingRequests = new Map();
const cachedGets = new Map();
const GET_CACHE_TTL = 5 * 60 * 1000;

export function getToken() {
  return window.localStorage.getItem(TOKEN_KEY);
}

function getRequestScope(token) {
  return token || "anonymous";
}

function getCacheKey(path, token) {
  return `${getRequestScope(token)}:${path}`;
}

export function setToken(token) {
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  window.localStorage.removeItem(TOKEN_KEY);
}

export function getCached(path) {
  return cachedGets.get(getCacheKey(path, getToken()))?.data;
}

export function clearGetCache() {
  cachedGets.clear();
}

export function prefetch(paths) {
  return Promise.all(paths.map((path) => apiRequest(path)));
}

function addErrorContext(fallback, reason) {
  const context = String(fallback || "")
    .replace(/\s*please try again\.?$/i, "")
    .replace(/[.!?]+$/, "")
    .trim();

  if (!context || context.toLowerCase() === "something went wrong") {
    return reason;
  }

  return `${context}. ${reason}`;
}

export function apiErrorMessage(
  error,
  fallback = "Something went wrong. Please try again.",
) {
  const status = Number(error?.status);
  const detail =
    typeof error?.data?.detail === "string" ? error.data.detail.trim() : "";
  const message =
    typeof error?.message === "string" ? error.message.trim() : "";

  if (status === 401) return "Your sign-in has expired. Please sign in again.";
  if (status === 403) return "You don't have permission to do that.";
  if (status === 404) return "We couldn't find the requested information.";
  if (status === 409) {
    return "This change conflicts with the latest data. Refresh and try again.";
  }
  if (status === 429) return "There were too many requests. Wait a moment and try again.";
  if (status >= 500) {
    return addErrorContext(
      fallback,
      "The server couldn't complete the request. Please try again.",
    );
  }

  if (message.toLowerCase().includes("invalid response")) {
    return addErrorContext(
      fallback,
      "The server returned an unexpected response. Please try again.",
    );
  }

  if (!status && error instanceof TypeError) {
    return addErrorContext(
      fallback,
      "Couldn't connect to the server. Check your connection and try again.",
    );
  }

  if (status === 400 || status === 422) {
    if (detail) return detail;
    if (message && !/^request failed(?: \(\d+\))?$/i.test(message)) {
      return message;
    }
    return fallback;
  }

  if (detail) return detail;
  if (message && !/^request failed(?: \(\d+\))?$/i.test(message)) {
    return message;
  }

  return fallback;
}

export async function apiRequest(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const isFormData = options.body instanceof FormData;
  const token = getToken();
  const cacheKey = getCacheKey(path, token);
  const requestKey = `${getRequestScope(token)}:${method}:${path}:${isFormData ? "" : options.body || ""}`;
  const canDeduplicate = !isFormData;
  const canReadCache = method === "GET" && options.cache === true;

  if (canReadCache) {
    const cached = cachedGets.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.data;
  }

  if (canDeduplicate && pendingRequests.has(requestKey)) {
    return pendingRequests.get(requestKey);
  }

  const request = (async () => {
    const headers = { ...options.headers };

    if (options.body && !isFormData && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    if (token) headers.Authorization = `Token ${token}`;

    const fetchOptions = { ...options };
    delete fetchOptions.cache;

    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      headers,
    });

    if (response.status === 204) return null;

    let data;
    try {
      data = await response.json();
    } catch {
      if (response.ok) {
        const contentType =
          response.headers.get("content-type") || "unknown content type";
        throw new Error(
          `The API returned an invalid response for ${path} (${contentType}). Check the API URL and server routing.`,
        );
      }

      data = {};
    }

    if (!response.ok) {
      if (response.status === 401) {
        clearToken();
        clearGetCache();
        window.dispatchEvent(new Event("fgc:auth-failure"));
      }

      const validationMessage = Object.values(data)
        .flatMap((value) => (Array.isArray(value) ? value : [value]))
        .find((value) => typeof value === "string");

      const error = new Error(
        data.detail ?? validationMessage ?? `Request failed (${response.status})`
      );
      error.status = response.status;
      error.data = data;
      throw error;
    }

    return data;
  })();

  if (canDeduplicate) pendingRequests.set(requestKey, request);

  try {
    const result = await request;

    if (method === "GET") {
      cachedGets.set(cacheKey, {
        data: result,
        expiresAt: Date.now() + GET_CACHE_TTL,
        path,
      });
    }

    return result;
  } finally {
    if (canDeduplicate) pendingRequests.delete(requestKey);

    if (method !== "GET") {
      for (const [key, cached] of cachedGets) {
        if (
          cached.path === path ||
          cached.path.split("/")[1] === path.split("/")[1]
        ) {
          cachedGets.delete(key);
        }
      }
    }
  }
}
