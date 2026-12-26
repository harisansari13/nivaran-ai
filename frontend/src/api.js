import { API_BASE_URL } from "./config";

export { API_BASE_URL };
const TOKEN_KEY = "nivaran_auth_token";
const USER_KEY = "nivaran_auth_user";

let unauthorizedHandler = null;

export function onUnauthorized(handler) {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) {
      unauthorizedHandler = null;
    }
  };
}

export function getAuthToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function getStoredUser() {
  try {
    const raw = sessionStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setAuthSession(token, user) {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
    sessionStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAuthSession() {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function request(path, options = {}) {
  const token = getAuthToken();
  const res = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== "/api/auth/login") {
      clearAuthSession();
      unauthorizedHandler?.();
    }
    const err = new Error(data.detail || `Request failed (${res.status})`);
    err.status = res.status;
    err.retryAfter = Number(res.headers.get("Retry-After") || 0) || null;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request("/health"),
  healthz: () => request("/healthz"),
  readyz: () => request("/readyz"),
  login: async (email, password) => {
    const data = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setAuthSession(data.access_token, data.user);
    return data;
  },
  me: () => request("/api/auth/me"),
  getCategories: () => request("/api/categories"),
  getDepartments: () => request("/api/departments"),
  extractDraft: (payload) =>
    request("/api/grievances/draft", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  submitGrievance: (payload, idempotencyKey = "") =>
    request("/api/grievances", {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {},
      body: JSON.stringify(payload),
    }),
  getGrievanceStatus: (id) =>
    request(`/api/grievances/${encodeURIComponent(id)}/status`),
  listGrievances: (params = "") => request(`/api/grievances${params}`),
  getGrievance: (id) => request(`/api/grievances/${encodeURIComponent(id)}`),
  searchHistory: (q) =>
    request(`/api/grievances/history${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  assignGrievance: (id, payload) =>
    request(`/api/grievances/${encodeURIComponent(id)}/assign`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  updateStatus: (id, payload) =>
    request(`/api/grievances/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  disputeGrievance: (id, payload) =>
    request(`/api/grievances/${encodeURIComponent(id)}/dispute`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  checkClosure: (id, payload) =>
    request(`/api/grievances/${encodeURIComponent(id)}/check-closure`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  draftReply: (id) =>
    request(`/api/grievances/${encodeURIComponent(id)}/draft-reply`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  verifyOutcome: (id, payload) =>
    request(`/api/grievances/${encodeURIComponent(id)}/verify-outcome`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listIncidents: () => request("/api/incidents"),
  confirmIncident: (incidentId, payload) =>
    request(`/api/incidents/${encodeURIComponent(incidentId)}/confirm`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  listWorkOrders: () => request("/api/work-orders"),
  createWorkOrder: (payload) =>
    request("/api/work-orders", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listAuditLogs: (actor = "") =>
    request(`/api/audit-logs${actor ? `?actor=${encodeURIComponent(actor)}` : ""}`),
  verifyAuditLedger: () => request("/api/audit/verify"),
  getTrace: (grievanceId) =>
    request(`/api/traces/${encodeURIComponent(grievanceId)}`),
  getAnalytics: () => request("/api/analytics"),
  getGovernanceAnalytics: () => request("/api/analytics/governance"),
  uploadDataset: (datasetType, file) => {
    const formData = new FormData();
    formData.append("dataset_type", datasetType);
    formData.append("file", file);
    return request("/api/datasets/upload", {
      method: "POST",
      body: formData,
    });
  },
};
