
// Use the same-origin Django route by default.
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL?.trim() || "/api";
const TOKEN_KEY = "fgcAuthToken";
const pendingRequests = new Map();
const cachedGets = new Map();
const GET_CACHE_TTL = 5 * 60 * 1000;

export function getToken() {
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  window.localStorage.removeItem(TOKEN_KEY);
}

export function getCached(path) {
  return cachedGets.get(path)?.data;
}

export function clearGetCache() {
  cachedGets.clear();
}

export function prefetch(paths) {
  return Promise.all(paths.map((path) => apiRequest(path)));
}

export async function apiRequest(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const isFormData = options.body instanceof FormData;
  const requestKey = `${method}:${path}:${isFormData ? "" : options.body || ""}`;
  const canDeduplicate = !isFormData;
  const canReadCache = method === "GET" && options.cache === true;

  if (canReadCache) {
    const cached = cachedGets.get(path);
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

    const token = getToken();
    if (token) headers.Authorization = `Token ${token}`;

    const { cache: _cache, ...fetchOptions } = options;

    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      headers,
    });

    if (response.status === 204) return null;

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (response.status === 401) clearToken();

      const validationMessage = Object.values(data)
        .flatMap((value) => (Array.isArray(value) ? value : [value]))
        .find((value) => typeof value === "string");

      const error = new Error(
        data.detail ?? validationMessage ?? "Request failed"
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
      cachedGets.set(path, {
        data: result,
        expiresAt: Date.now() + GET_CACHE_TTL,
      });
    }

    return result;
  } finally {
    if (canDeduplicate) pendingRequests.delete(requestKey);

    if (method !== "GET") {
      for (const key of cachedGets.keys()) {
        if (
          key === path ||
          key.split("/")[1] === path.split("/")[1]
        ) {
          cachedGets.delete(key);
        }
      }
    }
  }
}
