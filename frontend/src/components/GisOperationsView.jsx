import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import {
  Database,
  FileSpreadsheet,
  History,
  MapPin,
  Shield,
  UploadCloud,
  Wrench,
} from "lucide-react";
import { api } from "../api";

export default function GisOperationsView({
  analytics,
  workOrders,
  auditLogs,
  categories,
  departments,
  onRefresh,
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const layerGroupRef = useRef(null);

  const [subTab, setSubTab] = useState("gis");
  const [actorFilter, setActorFilter] = useState("");
  const [uploadType, setUploadType] = useState("history");
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadStatus, setUploadStatus] = useState("");
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyResults, setHistoryResults] = useState([]);

  const markers = analytics?.gis_markers || [];

  useEffect(() => {
    if (subTab !== "gis" || !mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current).setView([19.1383, 77.321], 9);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 18,
      }).addTo(map);
      layerGroupRef.current = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
    }

    const group = layerGroupRef.current;
    if (group) {
      group.clearLayers();
      markers.forEach((m) => {
        const color = m.sensitive
          ? "#e11d48"
          : m.sla_breach_risk
          ? "#d97706"
          : "#059669";

        const circle = L.circleMarker([m.lat, m.lng], {
          radius: 9,
          color,
          fillColor: color,
          fillOpacity: 0.75,
          weight: 2,
        });

        circle.bindPopup(
          `<div style="font-family:sans-serif;font-size:12px;">
            <strong>${m.grievance_id}</strong> (${m.category_id})<br/>
            <span>Taluka: ${m.taluka} (${m.locality})</span><br/>
            <span>Status: <b>${m.status}</b> | SLA Risk: <b>${m.sla_breach_risk ? "HIGH" : "LOW"}</b></span>
          </div>`
        );
        circle.addTo(group);
      });
    }

    setTimeout(() => {
      mapInstanceRef.current?.invalidateSize();
    }, 100);
  }, [subTab, markers]);

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  const handleUploadCsv = async (e) => {
    e.preventDefault();
    if (!uploadFile) return;
    setUploadStatus("Validating & ingesting CSV...");
    try {
      const res = await api.uploadDataset(uploadType, uploadFile);
      setUploadStatus(
        `Successfully ingested ${res.rows_ingested} rows into ${res.dataset_type}.`
      );
      setUploadFile(null);
      onRefresh();
    } catch (err) {
      setUploadStatus(`Validation Error: ${err.message}`);
    }
  };

  const handleHistorySearch = async (e) => {
    e.preventDefault();
    try {
      const res = await api.searchHistory(historyQuery);
      setHistoryResults(res.history || []);
    } catch {
      setHistoryResults([]);
    }
  };

  const filteredLogs = actorFilter
    ? auditLogs.filter((l) => l.actor === actorFilter)
    : auditLogs;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2">
        {[
          { id: "gis", label: "Nanded GIS Map", icon: MapPin },
          { id: "workorders", label: `Mock Work-Orders (${workOrders.length})`, icon: Wrench },
          { id: "audit", label: `Audit Logs (${auditLogs.length})`, icon: History },
          { id: "datasets", label: "Datasets & RAG History", icon: Database },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
                subTab === t.id
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {subTab === "gis" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Nanded District Broad-Taluka Grievance GIS
              </h3>
              <p className="flex items-center gap-1.5 text-xs text-slate-500">
                <Shield className="h-3.5 w-3.5 text-emerald-600" />
                Broad Taluka centroids only — personal identifiers and exact complainant locations are never exposed.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] font-semibold">
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full bg-emerald-600" /> On Track
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full bg-amber-600" /> SLA Breach Risk
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full bg-rose-600" /> Sensitive (Masked)
              </span>
            </div>
          </div>

          <div
            ref={mapContainerRef}
            className="h-[440px] w-full overflow-hidden rounded-xl border border-slate-200"
          />
        </div>
      )}

      {subTab === "workorders" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4">
            <h3 className="text-base font-bold text-slate-900">
              Mock Department Work-Orders & Simulated Webhooks
            </h3>
            <p className="text-xs text-slate-500">
              Simulated routing dispatches targeting placeholder mock_webhook_id channels.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Work Order</th>
                  <th className="px-3 py-2.5">Grievance</th>
                  <th className="px-3 py-2.5">Department</th>
                  <th className="px-3 py-2.5">Action Type</th>
                  <th className="px-3 py-2.5">Mock Webhook</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Payload</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workOrders.map((w) => (
                  <tr key={w.work_order_id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono font-bold text-slate-900">
                      {w.work_order_id}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-indigo-700">
                      {w.grievance_id}
                    </td>
                    <td className="px-3 py-2.5 font-mono">{w.department_id}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          w.action_type === "ESCALATION"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-indigo-100 text-indigo-800"
                        }`}
                      >
                        {w.action_type}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600">
                      {w.mock_webhook_id}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        {w.status}
                      </span>
                    </td>
                    <td className="max-w-xs truncate px-3 py-2.5 font-mono text-[11px] text-slate-600">
                      {JSON.stringify(w.payload)}
                    </td>
                  </tr>
                ))}
                {workOrders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      No mock work-orders dispatched yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === "audit" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Immutable AI_SYSTEM, HUMAN_OFFICER & CITIZEN Audit Trail
              </h3>
              <p className="text-xs text-slate-500">
                Every decision records actor, timestamp, agent/model, confidence, tool/action, policy rule, and reasoning.
              </p>
            </div>
            <select
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
            >
              <option value="">All Actors</option>
              <option value="AI_SYSTEM">AI_SYSTEM</option>
              <option value="HUMAN_OFFICER">HUMAN_OFFICER</option>
              <option value="CITIZEN">CITIZEN</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Timestamp</th>
                  <th className="px-3 py-2">Actor</th>
                  <th className="px-3 py-2">Agent / Model</th>
                  <th className="px-3 py-2">Tool / Action</th>
                  <th className="px-3 py-2">Grievance</th>
                  <th className="px-3 py-2">Policy Rule</th>
                  <th className="px-3 py-2">Reasoning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((l) => (
                  <tr key={l.log_id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-slate-500">
                      {new Date(l.created_at).toLocaleString()}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          l.actor === "AI_SYSTEM"
                            ? "bg-indigo-100 text-indigo-800"
                            : l.actor === "HUMAN_OFFICER"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {l.actor}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">{l.model_or_agent}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-800">
                      {l.tool_or_action}
                    </td>
                    <td className="px-3 py-2 font-mono font-semibold text-indigo-700">
                      {l.grievance_id || "—"}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                      {l.policy_rule_applied}
                    </td>
                    <td className="max-w-md px-3 py-2 text-slate-600">
                      {l.reasoning}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === "datasets" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <UploadCloud className="h-5 w-5 text-indigo-600" />
              Live CSV Dataset Refresh & Validator
            </h3>
            <p className="text-xs text-slate-500">
              Loaded: <b>{categories.length}</b> Categories,{" "}
              <b>{departments.length}</b> Departments,{" "}
              <b>{analytics?.kpis?.historical_rag_records ?? 0}</b> RAG Historical Cases.
            </p>
            <form onSubmit={handleUploadCsv} className="space-y-3">
              <select
                value={uploadType}
                onChange={(e) => setUploadType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold"
              >
                <option value="departments">department_directory.csv</option>
                <option value="categories">grievance_category_master.csv</option>
                <option value="history">mock_grievance_history.csv</option>
              </select>
              <input
                type="file"
                accept=".csv"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="w-full rounded-lg border border-dashed border-slate-300 p-2 text-xs"
              />
              <button
                type="submit"
                disabled={!uploadFile}
                className="w-full rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Validate & Ingest CSV
              </button>
              {uploadStatus && (
                <div className="rounded-lg bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-900">
                  {uploadStatus}
                </div>
              )}
            </form>
          </div>

          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <FileSpreadsheet className="h-5 w-5 text-indigo-600" />
              RAG Historical Precedent Explorer (Evidence Only)
            </h3>
            <form onSubmit={handleHistorySearch} className="flex gap-2">
              <input
                type="text"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search historical cases in MR / HI / EN (e.g. पाणी पुरवठा or pothole)..."
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Semantic Search
              </button>
            </form>
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {historyResults.map((h) => (
                <div
                  key={h.grievance_id}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span className="font-mono text-indigo-700">
                      {h.grievance_id} · {h.category}
                    </span>
                    {h.similarity !== undefined && (
                      <span className="rounded bg-indigo-100 px-2 py-0.5 font-mono text-[11px] text-indigo-800">
                        sim: {(h.similarity * 100).toFixed(1)}%
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-slate-700">
                    {h.complaint_snippet || h.complaint_text}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Taluka: {h.broad_location_taluka} | Status: {h.status} | Resolution:{" "}
                    {h.resolution_text}
                  </p>
                </div>
              ))}
              {historyResults.length === 0 && (
                <p className="py-6 text-center text-xs text-slate-400">
                  Run a semantic search above to inspect top-k historical RAG matches.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
