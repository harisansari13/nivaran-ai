import React, { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { motion } from "framer-motion";
import {
  ChevronDown,
  Database,
  FileSpreadsheet,
  History,
  Lock,
  MapPin,
  Shield,
  ShieldCheck,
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

  const talukaStats = useMemo(() => {
    const map = {};
    markers.forEach((m) => {
      const name = m.taluka || "Nanded";
      if (!map[name]) {
        map[name] = { taluka: name, total: 0, slaRisk: 0, sensitive: 0 };
      }
      map[name].total += 1;
      if (m.sla_breach_risk) map[name].slaRisk += 1;
      if (m.sensitive) map[name].sensitive += 1;
    });
    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [markers]);

  const totalSensitiveMasked = useMemo(
    () => markers.filter((m) => m.sensitive).length,
    [markers]
  );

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
          fillOpacity: 0.85,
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

  const maxTalukaCount = talukaStats[0]?.total || 1;

  return (
    <div className="space-y-6">
      {/* Masthead + Dark Segmented Sub-Tab Switcher */}
      <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-sky-400">
            03 / TELEMETRY, AUDIT TRAIL &amp; GIS OPERATIONS
          </span>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-[-0.015em] text-[#F4F4F5] sm:text-3xl">
            GIS, Mock Dispatches &amp; Compliance Logs
          </h2>
        </div>

        <div className="flex flex-wrap gap-1 self-start rounded-xl border border-white/10 bg-[#11141C] p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] lg:self-end">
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
                    className="absolute inset-0 -z-10 rounded-lg border border-white/15 bg-[#1C2230] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                  />
                )}
                <Icon className={`h-3.5 w-3.5 ${active ? "text-emerald-400" : ""}`} />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Nanded GIS Map + Live Taluka Telemetry Split */}
      {subTab === "gis" && (
        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
          <section className="rounded-2xl border border-white/[0.08] bg-[#11141C] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] lg:col-span-8">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-display text-sm font-semibold tracking-[-0.015em] text-[#F4F4F5]">
                  Nanded District Broad-Taluka Grievance GIS
                </h3>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400">
                  <Shield className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  Dark Matter geospatial layer · broad Taluka centroids only
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3.5 font-mono text-[11px] font-semibold text-zinc-300 sm:shrink-0">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
                  On Track
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.8)]" />
                  SLA Breach Risk
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.8)]" />
                  Sensitive Masked
                </span>
              </div>
            </div>

            <div
              ref={mapContainerRef}
              className="h-[540px] w-full overflow-hidden rounded-xl border border-white/10"
            />
          </section>

          {/* Live Taluka Breakdown & Privacy Guardrail Panel */}
          <aside className="flex flex-col justify-between gap-5 rounded-2xl border border-white/[0.08] bg-[#11141C] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] lg:col-span-4">
            <div>
              <div className="flex items-center justify-between border-b border-white/[0.07] pb-3.5">
                <div>
                  <h3 className="font-display text-sm font-semibold tracking-[-0.015em] text-[#F4F4F5]">
                    Live Taluka Telemetry
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Active geospatial cluster distribution
                  </p>
                </div>
                <span className="rounded border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-sky-300">
                  {markers.length} Marker{markers.length === 1 ? "" : "s"}
                </span>
              </div>

              <div className="mt-4 space-y-3">
                {talukaStats.length > 0 ? (
                  talukaStats.map((item) => {
                    const widthPct = Math.max(
                      12,
                      Math.round((item.total / maxTalukaCount) * 100)
                    );
                    return (
                      <div
                        key={item.taluka}
                        className="rounded-xl border border-white/[0.07] bg-[#171B26] p-3"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#F4F4F5]">
                            {item.taluka}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-sky-300">
                            {item.total} ticket{item.total === 1 ? "" : "s"}
                          </span>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-400"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                        <div className="mt-2 flex items-center gap-3 font-mono text-[10px] tabular-nums text-zinc-400">
                          <span className="text-amber-300">
                            SLA Risk: {item.slaRisk}
                          </span>
                          <span>·</span>
                          <span className="text-rose-300">
                            Masked: {item.sensitive}
                          </span>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="rounded-xl border border-dashed border-white/15 bg-[#0B0E14] p-6 text-center text-xs text-zinc-400">
                    No active grievances plotted yet. Submit a grievance in Tab 1 to populate Taluka telemetry.
                  </div>
                )}
              </div>
            </div>

            {/* Privacy-by-Design Centroid Masking Card */}
            <div className="rounded-xl border border-emerald-500/30 bg-[#0B0E14] p-4">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Privacy Guardrail Active
                </span>
                <span className="rounded border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  VERIFIED
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                All markers snap to broad Nanded Taluka centroids. Exact street addresses and complainant identifiers are never exposed on GIS layers.
              </p>
              <div className="mt-3 flex items-center justify-between border-t border-white/[0.07] pt-2.5 font-mono text-[11px] tabular-nums text-zinc-400">
                <span className="flex items-center gap-1.5 text-rose-300">
                  <Lock className="h-3 w-3" /> Identity-Hidden Cases:
                </span>
                <strong className="text-[#F4F4F5]">{totalSensitiveMasked}</strong>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Mock Work-Orders Table */}
      {subTab === "workorders" && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#11141C] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          <div className="mb-4 border-b border-white/[0.07] pb-3.5">
            <h3 className="font-display text-sm font-semibold tracking-[-0.015em] text-[#F4F4F5]">
              Mock Department Work-Orders &amp; Simulated Webhooks
            </h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              All routing actions target placeholder mock_webhook_id channels in department_directory.csv.
            </p>
          </div>
          <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#171B26] font-mono text-xs uppercase tracking-wider text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Work Order</th>
                  <th className="px-4 py-3">Grievance</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Action Type</th>
                  <th className="px-4 py-3">Mock Webhook</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Payload</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {workOrders.map((w) => (
                  <tr key={w.work_order_id} className="transition-colors hover:bg-white/[0.03]">
                    <td className="px-4 py-3 font-mono font-bold tabular-nums text-[#F4F4F5]">
                      {w.work_order_id}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-sky-300">
                      {w.grievance_id}
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-300">
                      {w.department_id}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          w.action_type === "ESCALATION"
                            ? "border-rose-500/35 bg-rose-500/15 text-rose-300"
                            : "border-sky-500/30 bg-sky-500/10 text-sky-300"
                        }`}
                      >
                        {w.action_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400">
                      {w.mock_webhook_id}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={w.status} />
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 font-mono text-[11px] text-zinc-400">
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

      {/* Immutable Audit Logs Table */}
      {subTab === "audit" && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#11141C] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-3.5">
            <div>
              <h3 className="font-display text-sm font-semibold tracking-[-0.015em] text-[#F4F4F5]">
                Immutable AI_SYSTEM, HUMAN_OFFICER &amp; CITIZEN Audit Trail
              </h3>
              <p className="mt-0.5 text-xs text-zinc-400">
                Records actor, timestamp, model/agent, confidence, tool/action, policy rule, and decision summary.
              </p>
            </div>
            <div className="relative">
              <select
                aria-label="Filter Audit Actor"
                value={actorFilter}
                onChange={(e) => setActorFilter(e.target.value)}
                className="appearance-none rounded-lg border border-white/12 bg-[#171B26] py-1.5 pl-3 pr-8 text-xs font-semibold text-[#F4F4F5] focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="">All Actors</option>
                <option value="AI_SYSTEM">AI_SYSTEM</option>
                <option value="HUMAN_OFFICER">HUMAN_OFFICER</option>
                <option value="CITIZEN">CITIZEN</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            </div>
          </div>
          <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#171B26] font-mono text-xs uppercase tracking-wider text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Agent / Model</th>
                  <th className="px-4 py-3">Tool / Action</th>
                  <th className="px-4 py-3">Grievance</th>
                  <th className="px-4 py-3">Policy Rule</th>
                  <th className="px-4 py-3">Reasoning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filteredLogs.map((l) => (
                  <tr key={l.log_id} className="transition-colors hover:bg-white/[0.03]">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] tabular-nums text-zinc-400">
                      {new Date(l.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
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
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-300">
                      {l.model_or_agent}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#F4F4F5]">
                      {l.tool_or_action}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold tabular-nums text-sky-300">
                      {l.grievance_id || "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-400">
                      {l.policy_rule_applied}
                    </td>
                    <td className="max-w-md px-4 py-3 leading-relaxed text-zinc-300">
                      {l.reasoning}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Datasets & RAG Precedent Explorer */}
      {subTab === "datasets" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#11141C] p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] lg:col-span-5">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-[-0.015em] text-[#F4F4F5]">
              <UploadCloud className="h-4.5 w-4.5 text-emerald-400" />
              Live CSV Dataset Refresh &amp; Validator
            </h3>
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/[0.08] bg-[#0B0E14] p-3.5 text-center font-mono text-xs tabular-nums">
              <div>
                <div className="text-[10px] uppercase text-zinc-400">Categories</div>
                <div className="mt-1 text-lg font-bold text-[#F4F4F5]">
                  {categories.length}
                </div>
              </div>
              <div className="border-x border-white/[0.08]">
                <div className="text-[10px] uppercase text-zinc-400">Depts</div>
                <div className="mt-1 text-lg font-bold text-[#F4F4F5]">
                  {departments.length}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-zinc-400">RAG Rows</div>
                <div className="mt-1 text-lg font-bold text-emerald-400">
                  {analytics?.kpis?.historical_rag_records ?? 0}
                </div>
              </div>
            </div>

            <form onSubmit={handleUploadCsv} className="space-y-3">
              <div className="relative">
                <select
                  value={uploadType}
                  onChange={(e) => setUploadType(e.target.value)}
                  className="w-full appearance-none rounded-lg border border-white/10 bg-[#171B26] py-2 pl-3 pr-8 text-xs font-semibold text-[#F4F4F5] focus:border-emerald-500/60 focus:outline-none"
                >
                  <option value="departments">department_directory.csv</option>
                  <option value="categories">grievance_category_master.csv</option>
                  <option value="history">mock_grievance_history.csv</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              </div>
              <input
                type="file"
                accept=".csv"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="w-full rounded-lg border border-dashed border-white/15 bg-[#0B0E14] p-3 text-xs text-zinc-300"
              />
              <DisplacementButton
                type="submit"
                variant="primary"
                disabled={!uploadFile}
                className="w-full py-2.5"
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

          <section className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#11141C] p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] lg:col-span-7">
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
                className="flex-1 rounded-lg border border-white/10 bg-[#0B0E14] px-3.5 py-2 text-xs text-[#F4F4F5] placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
              />
              <DisplacementButton type="submit" variant="primary">
                Semantic Search
              </DisplacementButton>
            </form>
            <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {historyResults.map((h) => (
                <div
                  key={h.grievance_id}
                  className="rounded-xl border border-white/[0.08] bg-[#171B26] p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                    <span className="font-mono tabular-nums text-sky-300">
                      {h.grievance_id} · {h.category}
                    </span>
                    {h.similarity !== undefined && (
                      <span className="rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.2)]">
                        sim: {(h.similarity * 100).toFixed(1)}%
                      </span>
                    )}
                  </div>
                  <p className="mt-2 leading-relaxed text-zinc-200">
                    {h.complaint_snippet || h.complaint_text}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-[10px]">
                    <span className="rounded border border-white/10 bg-[#0B0E14] px-2 py-0.5 text-zinc-300">
                      Taluka: {h.broad_location_taluka}
                    </span>
                    <span className="rounded border border-white/10 bg-[#0B0E14] px-2 py-0.5 text-zinc-300">
                      Status: {h.status}
                    </span>
                    {h.resolution_text && (
                      <span className="rounded border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-emerald-200">
                        {h.resolution_text}
                      </span>
                    )}
                  </div>
                </div>
              ))}
              {historyResults.length === 0 && (
                <div className="rounded-xl border border-dashed border-white/15 bg-[#0B0E14] py-10 text-center text-xs text-zinc-500">
                  Run a semantic search above to inspect top-k historical RAG precedents.
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
