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

export function formatApiError(errOrDetail, fallback = "Request failed.") {
  if (!errOrDetail) return fallback;
  if (typeof errOrDetail === "string") return errOrDetail.trim() || fallback;
  if (errOrDetail instanceof Error) {
    return formatApiError(errOrDetail.message, fallback);
  }
  if (Array.isArray(errOrDetail)) {
    const parts = errOrDetail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          const loc = Array.isArray(item.loc)
            ? item.loc.map((p) => String(p)).join(".")
            : "";
          const msg = item.msg || item.message || item.error || "";
          if (loc && msg) return `${loc}: ${msg}`;
          if (msg) return String(msg);
        }
        return "";
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join(" · ") : fallback;
  }
  if (typeof errOrDetail === "object") {
    const head =
      errOrDetail.message ||
      errOrDetail.error ||
      errOrDetail.detail ||
      "";
    const extras = [];
    if (Array.isArray(errOrDetail.missing_fields) && errOrDetail.missing_fields.length > 0) {
      extras.push(`Missing: ${errOrDetail.missing_fields.join(", ")}`);
    }
    if (Array.isArray(errOrDetail.reasons) && errOrDetail.reasons.length > 0) {
      extras.push(errOrDetail.reasons.map((r) => (typeof r === "string" ? r : JSON.stringify(r))).join("; "));
    }
    const combined = [head, ...extras].filter(Boolean).join(" — ");
    return combined || fallback;
  }
  return String(errOrDetail);
}

async function request(path, options = {}) {
  const token = getAuthToken();
  const { headers: optionHeaders, ...restOptions } = options;
  const mergedHeaders = {
    ...(restOptions.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(optionHeaders || {}),
  };
  const method = String(restOptions.method || "GET").toUpperCase();
  const retryableRead = method === "GET" || method === "HEAD" || method === "OPTIONS";
  const maxAttempts = retryableRead ? 3 : 1;
  let res;
  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      res = await fetch(`${API_BASE_URL}${path}`, {
        ...restOptions,
        headers: mergedHeaders,
        signal: controller.signal,
      });
      if (retryableRead && [502, 503, 504].includes(res.status) && attempt < maxAttempts - 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 250 * 2 ** attempt));
        continue;
      }
      break;
    } catch (err) {
      lastError = err;
      if (!retryableRead || attempt >= maxAttempts - 1) throw err;
      await new Promise((resolve) => window.setTimeout(resolve, 250 * 2 ** attempt));
    } finally {
      window.clearTimeout(timer);
    }
  }
  if (!res) throw lastError || new Error("Request failed.");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== "/api/auth/login") {
      clearAuthSession();
      unauthorizedHandler?.();
    }
    const errMessage = formatApiError(
      data.detail ?? data.message ?? data.error,
      `Request failed (${res.status})`
    );
    const err = new Error(errMessage);
    err.status = res.status;
    err.detail = data.detail;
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
  // Extension 07: Simulated Clock & Idempotent Escalation Ladder
  getClock: () => request("/api/clock"),
  advanceClock: (payload) =>
    request("/api/clock/advance", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  resetClock: () =>
    request("/api/clock/reset", {
      method: "POST",
    }),
  runEscalationsCheck: () =>
    request("/api/escalations/check", {
      method: "POST",
    }),
  getGrievanceTimeline: (ticketId) =>
    request(`/api/grievances/${encodeURIComponent(ticketId)}/timeline`),
  reopenEscalateGrievance: (ticketId, payload) =>
    request(`/api/grievances/${encodeURIComponent(ticketId)}/reopen-escalate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  // Extension 03: Linked Multi-Dept Tasks DAG & Hand-Off Loop Detector
  listGrievanceTasks: (ticketId) =>
    request(`/api/grievances/${encodeURIComponent(ticketId)}/tasks`),
  createOrDecomposeTasks: (ticketId, payload) =>
    request(`/api/grievances/${encodeURIComponent(ticketId)}/tasks`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateTask: (taskId, payload) =>
    request(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  transferTask: (taskId, payload) =>
    request(`/api/tasks/${encodeURIComponent(taskId)}/transfer`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  checkDagClosure: (ticketId) =>
    request(`/api/grievances/${encodeURIComponent(ticketId)}/closure-check-dag`, {
      method: "POST",
    }),
  // Extension 04: Field Verification & Anti-Spoofing
  uploadMedia: (file, grievanceId = "", role = "evidence") => {
    const formData = new FormData();
    formData.append("file", file);
    if (grievanceId) formData.append("grievance_id", grievanceId);
    formData.append("role", role);
    return request("/api/media/upload", {
      method: "POST",
      body: formData,
    });
  },
  getEvidence: (ticketId) =>
    request(`/api/grievances/${encodeURIComponent(ticketId)}/evidence`),
  verifyEvidence: (ticketId, payload) =>
    request(`/api/grievances/${encodeURIComponent(ticketId)}/verify-evidence`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  // Extension 05: Silent Citizens
  checkSilentCitizens: (thresholdHours = 24) =>
    request(`/api/citizens/check-silence?threshold_hours=${encodeURIComponent(thresholdHours)}`, {
      method: "POST",
    }),
  // Extension 06: Recurring Hotspots & Root Causes
  getHotspots: () => request("/api/analytics/hotspots"),
  approveHotspotInspection: (hotspotId) =>
    request(`/api/hotspots/${encodeURIComponent(hotspotId)}/approve-inspection`, {
      method: "POST",
    }),
  // Extension 01: Live Policy Manager
  getActivePolicy: () => request("/api/policy/active"),
  getPolicyVersions: () => request("/api/policy/versions"),
  applyPolicyPreset: (preset) =>
    request(`/api/policy/apply?preset=${encodeURIComponent(preset)}`, {
      method: "POST",
    }),
  reapplyPolicy: () =>
    request("/api/policy/reapply", {
      method: "POST",
    }),
};
