const API_BASE = "";

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.detail || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request("/health"),
  getCategories: () => request("/api/categories"),
  getDepartments: () => request("/api/departments"),
  extractDraft: (payload) =>
    request("/api/grievances/draft", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  submitGrievance: (payload) =>
    request("/api/grievances", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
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
  getTrace: (grievanceId) =>
    request(`/api/traces/${encodeURIComponent(grievanceId)}`),
  getAnalytics: () => request("/api/analytics"),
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
