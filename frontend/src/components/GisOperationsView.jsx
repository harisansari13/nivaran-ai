import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { motion } from "framer-motion";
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
import { DisplacementButton, StatusBadge } from "./ui/Primitives";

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
          ? "#be123c"
          : m.sla_breach_risk
          ? "#b45309"
          : "#047857";

        const circle = L.circleMarker([m.lat, m.lng], {
          radius: 9,
          color,
          fillColor: color,
          fillOpacity: 0.78,
          weight: 2,
        });

        circle.bindPopup(
          `<div style="font-family:Plus Jakarta Sans, sans-serif;font-size:12px;">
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

  const subTabs = [
    { id: "gis", label: "Nanded GIS Map", icon: MapPin },
    { id: "workorders", label: `Mock Work-Orders (${workOrders.length})`, icon: Wrench },
    { id: "audit", label: `Audit Logs (${auditLogs.length})`, icon: History },
    { id: "datasets", label: "Datasets & RAG History", icon: Database },
  ];

  return (
    <div className="space-y-6">
      {/* Masthead */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-200/80 pb-5">
        <div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
            03 / Telemetry, Audit Trail & GIS Operations
          </span>
          <h2 className="mt-1 text-2xl font-extrabold tracking-[-0.01em] text-[#111315] sm:text-3xl">
            GIS, Mock Dispatches & Compliance Logs
          </h2>
        </div>

        {/* Sub-navigation Pill */}
        <div className="flex flex-wrap gap-1 rounded-xl border border-zinc-200 bg-[#F3F2EE] p-1">
          {subTabs.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`relative z-10 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold tracking-normal transition-colors ${
                  active ? "text-[#FAF9F6]" : "text-zinc-600 hover:text-[#111315]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="ops-subtab-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 -z-10 rounded-lg bg-[#111315]"
                  />
                )}
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* GIS Map */}
      {subTab === "gis" && (
        <section className="rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(17,19,21,0.04)]">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-bold tracking-normal text-[#111315]">
                Nanded District Broad-Taluka Grievance GIS
              </h3>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500">
                <Shield className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                Privacy-by-design: Displays broad Taluka centroids only — personal identifiers and street locations are never exposed.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3.5 font-mono text-[11px] font-semibold text-zinc-700 sm:shrink-0">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-700" /> On Track
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-700" /> SLA Breach Risk
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-700" /> Sensitive (Masked)
              </span>
            </div>
          </div>

          <div
            ref={mapContainerRef}
            className="h-[460px] w-full overflow-hidden rounded-xl border border-zinc-200"
          />
        </section>
      )}

      {/* Mock Work-Orders */}
      {subTab === "workorders" && (
        <section className="rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(17,19,21,0.04)]">
          <div className="mb-4 border-b border-zinc-100 pb-3">
            <h3 className="text-sm font-bold tracking-normal text-[#111315]">
              Mock Department Work-Orders & Simulated Webhooks
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              All routing actions target placeholder mock_webhook_id channels in department_directory.csv.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-[#FAF9F6] font-mono text-[10px] uppercase tracking-wider text-zinc-500">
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
              <tbody className="divide-y divide-zinc-100">
                {workOrders.map((w) => (
                  <tr key={w.work_order_id} className="hover:bg-[#FAF9F6]">
                    <td className="px-3 py-2.5 font-mono font-bold tabular-nums text-[#111315]">
                      {w.work_order_id}
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-zinc-700">
                      {w.grievance_id}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-zinc-700">
                      {w.department_id}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          w.action_type === "ESCALATION"
                            ? "border-rose-300 bg-rose-50 text-rose-900"
                            : "border-zinc-300 bg-[#F3F2EE] text-[#111315]"
                        }`}
                      >
                        {w.action_type}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-zinc-600">
                      {w.mock_webhook_id}
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={w.status} />
                    </td>
                    <td className="max-w-xs truncate px-3 py-2.5 font-mono text-[11px] text-zinc-500">
                      {JSON.stringify(w.payload)}
                    </td>
                  </tr>
                ))}
                {workOrders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-zinc-400">
                      No mock work-orders dispatched yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Immutable Audit Logs */}
      {subTab === "audit" && (
        <section className="rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(17,19,21,0.04)]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3">
            <div>
              <h3 className="text-sm font-bold tracking-normal text-[#111315]">
                Immutable AI_SYSTEM, HUMAN_OFFICER & CITIZEN Audit Trail
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500">
                Records actor, timestamp, model/agent, confidence, tool/action, policy rule, and decision summary.
              </p>
            </div>
            <select
              aria-label="Filter Audit Actor"
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-[#FAF9F6] px-3 py-1.5 text-xs font-semibold text-[#111315] focus:border-[#111315] focus:outline-none"
            >
              <option value="">All Actors</option>
              <option value="AI_SYSTEM">AI_SYSTEM</option>
              <option value="HUMAN_OFFICER">HUMAN_OFFICER</option>
              <option value="CITIZEN">CITIZEN</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-[#FAF9F6] font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-3 py-2.5">Timestamp</th>
                  <th className="px-3 py-2.5">Actor</th>
                  <th className="px-3 py-2.5">Agent / Model</th>
                  <th className="px-3 py-2.5">Tool / Action</th>
                  <th className="px-3 py-2.5">Grievance</th>
                  <th className="px-3 py-2.5">Policy Rule</th>
                  <th className="px-3 py-2.5">Reasoning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filteredLogs.map((l) => (
                  <tr key={l.log_id} className="hover:bg-[#FAF9F6]">
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] tabular-nums text-zinc-500">
                      {new Date(l.created_at).toLocaleString()}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          l.actor === "AI_SYSTEM"
                            ? "border-[#111315] bg-[#111315] text-[#FAF9F6]"
                            : l.actor === "HUMAN_OFFICER"
                            ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                            : "border-amber-300 bg-amber-50 text-amber-950"
                        }`}
                      >
                        {l.actor}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-700">
                      {l.model_or_agent}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-[#111315]">
                      {l.tool_or_action}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold tabular-nums text-[#111315]">
                      {l.grievance_id || "—"}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-600">
                      {l.policy_rule_applied}
                    </td>
                    <td className="max-w-md px-3 py-2.5 leading-relaxed text-zinc-600">
                      {l.reasoning}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Datasets & RAG History */}
      {subTab === "datasets" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="space-y-4 rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(17,19,21,0.04)] lg:col-span-5">
            <h3 className="flex items-center gap-2 text-sm font-bold tracking-normal text-[#111315]">
              <UploadCloud className="h-4.5 w-4.5 text-[#111315]" />
              Live CSV Dataset Refresh & Validator
            </h3>
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-200 bg-[#FAF9F6] p-3 text-center font-mono text-xs tabular-nums">
              <div>
                <div className="text-[10px] uppercase text-zinc-500">Categories</div>
                <div className="mt-0.5 text-base font-bold text-[#111315]">
                  {categories.length}
                </div>
              </div>
              <div className="border-x border-zinc-200">
                <div className="text-[10px] uppercase text-zinc-500">Depts</div>
                <div className="mt-0.5 text-base font-bold text-[#111315]">
                  {departments.length}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-zinc-500">RAG Rows</div>
                <div className="mt-0.5 text-base font-bold text-[#111315]">
                  {analytics?.kpis?.historical_rag_records ?? 0}
                </div>
              </div>
            </div>

            <form onSubmit={handleUploadCsv} className="space-y-3">
              <select
                value={uploadType}
                onChange={(e) => setUploadType(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-[#111315] focus:border-[#111315] focus:outline-none"
              >
                <option value="departments">department_directory.csv</option>
                <option value="categories">grievance_category_master.csv</option>
                <option value="history">mock_grievance_history.csv</option>
              </select>
              <input
                type="file"
                accept=".csv"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="w-full rounded-lg border border-dashed border-zinc-300 bg-[#FAF9F6] p-2.5 text-xs text-zinc-700"
              />
              <DisplacementButton
                type="submit"
                variant="primary"
                disabled={!uploadFile}
                className="w-full"
              >
                Validate & Ingest CSV
              </DisplacementButton>
              {uploadStatus && (
                <div className="rounded-lg border border-zinc-300 bg-[#F3F2EE] px-3 py-2 text-xs font-semibold text-[#111315]">
                  {uploadStatus}
                </div>
              )}
            </form>
          </section>

          <section className="space-y-4 rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(17,19,21,0.04)] lg:col-span-7">
            <h3 className="flex items-center gap-2 text-sm font-bold tracking-normal text-[#111315]">
              <FileSpreadsheet className="h-4.5 w-4.5 text-[#111315]" />
              RAG Historical Precedent Explorer (Evidence Only)
            </h3>
            <form onSubmit={handleHistorySearch} className="flex gap-2">
              <input
                type="text"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search historical cases in MR / HI / EN (e.g. पाणी पुरवठा or pothole)..."
                className="flex-1 rounded-lg border border-zinc-300 bg-[#FAF9F6] px-3 py-2 text-xs text-[#111315] focus:border-[#111315] focus:bg-white focus:outline-none"
              />
              <DisplacementButton type="submit" variant="primary">
                Semantic Search
              </DisplacementButton>
            </form>
            <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
              {historyResults.map((h) => (
                <div
                  key={h.grievance_id}
                  className="rounded-xl border border-zinc-200 bg-[#FAF9F6] p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span className="font-mono tabular-nums text-[#111315]">
                      {h.grievance_id} · {h.category}
                    </span>
                    {h.similarity !== undefined && (
                      <span className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-emerald-900">
                        sim {(h.similarity * 100).toFixed(1)}%
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 leading-relaxed text-zinc-700">
                    {h.complaint_snippet || h.complaint_text}
                  </p>
                  <p className="mt-1.5 font-mono text-[11px] text-zinc-500">
                    Taluka: {h.broad_location_taluka} · Status: {h.status} ·{" "}
                    {h.resolution_text}
                  </p>
                </div>
              ))}
              {historyResults.length === 0 && (
                <p className="py-8 text-center text-xs text-zinc-400">
                  Run a semantic search above to inspect top-k historical RAG precedents.
                </p>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
