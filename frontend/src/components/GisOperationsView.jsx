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
      L.tileLayer(
        "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
        {
          attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
          maxZoom: 18,
        }
      ).addTo(map);
      layerGroupRef.current = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
    }

    const group = layerGroupRef.current;
    if (group) {
      group.clearLayers();
      markers.forEach((m) => {
        const color = m.sensitive
          ? "#F43F5E"
          : m.sla_breach_risk
          ? "#F59E0B"
          : "#10B981";

        const circle = L.circleMarker([m.lat, m.lng], {
          radius: 9,
          color,
          fillColor: color,
          fillOpacity: 0.78,
          weight: 2,
        });

        circle.bindPopup(
          `<div style="font-family:Inter,sans-serif;font-size:12px;color:#F4F4F5;">
            <strong style="color:#38BDF8;">${m.grievance_id}</strong> (${m.category_id})<br/>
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
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-sky-400">
            03 / TELEMETRY, AUDIT TRAIL &amp; GIS OPERATIONS
          </span>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-[-0.015em] text-[#F4F4F5] sm:text-3xl">
            GIS, Mock Dispatches &amp; Compliance Logs
          </h2>
        </div>

        {/* Sub-navigation Pill */}
        <div className="flex flex-wrap gap-1 rounded-xl border border-white/10 bg-[#11141C] p-1">
          {subTabs.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`relative z-10 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold tracking-normal transition-colors ${
                  active ? "text-[#F4F4F5]" : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="ops-subtab-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 -z-10 rounded-lg border border-white/15 bg-[#1C2230]"
                  />
                )}
                <Icon className={`h-3.5 w-3.5 ${active ? "text-emerald-400" : ""}`} />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* GIS Map */}
      {subTab === "gis" && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#11141C] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold tracking-[-0.015em] text-[#F4F4F5]">
                Nanded District Broad-Taluka Grievance GIS
              </h3>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400">
                <Shield className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                Privacy-by-design: Displays broad Taluka centroids only — personal identifiers and street locations are never exposed.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3.5 font-mono text-[11px] font-semibold text-zinc-300 sm:shrink-0">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> On Track
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> SLA Breach Risk
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400" /> Sensitive (Masked)
              </span>
            </div>
          </div>

          <div
            ref={mapContainerRef}
            className="h-[500px] w-full overflow-hidden rounded-xl border border-white/10"
          />
        </section>
      )}

      {/* Mock Work-Orders */}
      {subTab === "workorders" && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#11141C] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          <div className="mb-4 border-b border-white/[0.07] pb-3">
            <h3 className="font-display text-sm font-semibold tracking-[-0.015em] text-[#F4F4F5]">
              Mock Department Work-Orders &amp; Simulated Webhooks
            </h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              All routing actions target placeholder mock_webhook_id channels in department_directory.csv.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#0B0E14] font-mono text-[10px] uppercase tracking-wider text-zinc-400">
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
              <tbody className="divide-y divide-white/[0.06]">
                {workOrders.map((w) => (
                  <tr key={w.work_order_id} className="hover:bg-white/[0.03]">
                    <td className="px-3 py-2.5 font-mono font-bold tabular-nums text-[#F4F4F5]">
                      {w.work_order_id}
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-sky-300">
                      {w.grievance_id}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-zinc-300">
                      {w.department_id}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          w.action_type === "ESCALATION"
                            ? "border-rose-500/35 bg-rose-500/15 text-rose-300"
                            : "border-white/15 bg-[#171B26] text-zinc-200"
                        }`}
                      >
                        {w.action_type}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-zinc-400">
                      {w.mock_webhook_id}
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={w.status} />
                    </td>
                    <td className="max-w-xs truncate px-3 py-2.5 font-mono text-[11px] text-zinc-400">
                      {JSON.stringify(w.payload)}
                    </td>
                  </tr>
                ))}
                {workOrders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-zinc-500">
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
        <section className="rounded-2xl border border-white/[0.08] bg-[#11141C] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-3">
            <div>
              <h3 className="font-display text-sm font-semibold tracking-[-0.015em] text-[#F4F4F5]">
                Immutable AI_SYSTEM, HUMAN_OFFICER &amp; CITIZEN Audit Trail
              </h3>
              <p className="mt-0.5 text-xs text-zinc-400">
                Records actor, timestamp, model/agent, confidence, tool/action, policy rule, and decision summary.
              </p>
            </div>
            <select
              aria-label="Filter Audit Actor"
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
              className="rounded-lg border border-white/12 bg-[#171B26] px-3 py-1.5 text-xs font-semibold text-[#F4F4F5] focus:border-emerald-500/60 focus:outline-none"
            >
              <option value="">All Actors</option>
              <option value="AI_SYSTEM">AI_SYSTEM</option>
              <option value="HUMAN_OFFICER">HUMAN_OFFICER</option>
              <option value="CITIZEN">CITIZEN</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#0B0E14] font-mono text-[10px] uppercase tracking-wider text-zinc-400">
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
              <tbody className="divide-y divide-white/[0.06]">
                {filteredLogs.map((l) => (
                  <tr key={l.log_id} className="hover:bg-white/[0.03]">
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] tabular-nums text-zinc-400">
                      {new Date(l.created_at).toLocaleString()}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          l.actor === "AI_SYSTEM"
                            ? "border-sky-500/35 bg-sky-500/15 text-sky-300"
                            : l.actor === "HUMAN_OFFICER"
                            ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                            : "border-amber-500/35 bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {l.actor}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-300">
                      {l.model_or_agent}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-[#F4F4F5]">
                      {l.tool_or_action}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold tabular-nums text-sky-300">
                      {l.grievance_id || "—"}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-400">
                      {l.policy_rule_applied}
                    </td>
                    <td className="max-w-md px-3 py-2.5 leading-relaxed text-zinc-300">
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
          <section className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#11141C] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] lg:col-span-5">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-[-0.015em] text-[#F4F4F5]">
              <UploadCloud className="h-4.5 w-4.5 text-emerald-400" />
              Live CSV Dataset Refresh &amp; Validator
            </h3>
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/[0.08] bg-[#0B0E14] p-3 text-center font-mono text-xs tabular-nums">
              <div>
                <div className="text-[10px] uppercase text-zinc-400">Categories</div>
                <div className="mt-0.5 text-base font-bold text-[#F4F4F5]">
                  {categories.length}
                </div>
              </div>
              <div className="border-x border-white/[0.08]">
                <div className="text-[10px] uppercase text-zinc-400">Depts</div>
                <div className="mt-0.5 text-base font-bold text-[#F4F4F5]">
                  {departments.length}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-zinc-400">RAG Rows</div>
                <div className="mt-0.5 text-base font-bold text-emerald-400">
                  {analytics?.kpis?.historical_rag_records ?? 0}
                </div>
              </div>
            </div>

            <form onSubmit={handleUploadCsv} className="space-y-3">
              <select
                value={uploadType}
                onChange={(e) => setUploadType(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#171B26] px-3 py-2 text-xs font-semibold text-[#F4F4F5] focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="departments">department_directory.csv</option>
                <option value="categories">grievance_category_master.csv</option>
                <option value="history">mock_grievance_history.csv</option>
              </select>
              <input
                type="file"
                accept=".csv"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="w-full rounded-lg border border-dashed border-white/15 bg-[#0B0E14] p-2.5 text-xs text-zinc-300"
              />
              <DisplacementButton
                type="submit"
                variant="primary"
                disabled={!uploadFile}
                className="w-full"
              >
                Validate &amp; Ingest CSV
              </DisplacementButton>
              {uploadStatus && (
                <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200">
                  {uploadStatus}
                </div>
              )}
            </form>
          </section>

          <section className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#11141C] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] lg:col-span-7">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-[-0.015em] text-[#F4F4F5]">
              <FileSpreadsheet className="h-4.5 w-4.5 text-sky-400" />
              RAG Historical Precedent Explorer (Evidence Only)
            </h3>
            <form onSubmit={handleHistorySearch} className="flex gap-2">
              <input
                type="text"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search historical cases in MR / HI / EN (e.g. पाणी पुरवठा or pothole)..."
                className="flex-1 rounded-lg border border-white/10 bg-[#0B0E14] px-3 py-2 text-xs text-[#F4F4F5] placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
              />
              <DisplacementButton type="submit" variant="primary">
                Semantic Search
              </DisplacementButton>
            </form>
            <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
              {historyResults.map((h) => (
                <div
                  key={h.grievance_id}
                  className="rounded-xl border border-white/[0.08] bg-[#0B0E14] p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span className="font-mono tabular-nums text-sky-300">
                      {h.grievance_id} · {h.category}
                    </span>
                    {h.similarity !== undefined && (
                      <span className="rounded border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-emerald-300">
                        sim {(h.similarity * 100).toFixed(1)}%
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 leading-relaxed text-zinc-200">
                    {h.complaint_snippet || h.complaint_text}
                  </p>
                  <p className="mt-1.5 font-mono text-[11px] text-zinc-400">
                    Taluka: {h.broad_location_taluka} · Status: {h.status} ·{" "}
                    {h.resolution_text}
                  </p>
                </div>
              ))}
              {historyResults.length === 0 && (
                <p className="py-8 text-center text-xs text-zinc-500">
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
