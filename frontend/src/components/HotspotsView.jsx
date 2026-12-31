import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  GitMerge,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { api } from "../api";

export default function HotspotsView() {
  const [data, setData] = useState({ single_incident_clusters: [], recurring_hotspots: [] });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.getHotspots();
      setData(res);
    } catch (err) {
      setError(err.message || "Unable to load hotspot analysis.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleApprove = async (hotspotId) => {
    setBusyId(hotspotId);
    setError("");
    try {
      await api.approveHotspotInspection(hotspotId);
      await load();
    } catch (err) {
      setError(err.message || "Could not approve inspection.");
    } finally {
      setBusyId("");
    }
  };

  return (
    <div className="space-y-4 rounded-[18px_14px_20px_15px] border-2 border-white/10 bg-[#0A0A1A] p-4 shadow-[0_12px_36px_-18px_rgba(0,0,0,0.75)] sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px_10px_16px_11px] border-2 border-white/15 bg-[#0E0F21] px-5 py-3.5 shadow-[0_10px_28px_-14px_rgba(0,0,0,0.7)]">
        <div>
          <h3 className="font-display text-base font-bold tracking-tight text-white">
            Recurring Hotspots &amp; Possible Root Causes
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Separates one-time burst clusters from recurring post-repair infrastructure faults.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-[#121428] px-3 text-xs font-semibold text-slate-100 shadow-sm transition-colors hover:border-purple-400/40 hover:bg-[#1B1E3B] hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Analysis
        </button>
      </div>

      {error && (
        <div className="rounded-[12px_9px_13px_10px] border-2 border-rose-500/35 bg-rose-500/15 px-4 py-2.5 text-xs font-medium text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        {/* Left: Single-Incident Burst Clusters (own vertical scroll on desktop) */}
        <section className="flex flex-col rounded-[16px_12px_18px_13px] border-2 border-white/15 bg-[#0E0F21] p-5 shadow-[0_10px_28px_-14px_rgba(0,0,0,0.7)]">
          <div className="flex shrink-0 items-center gap-2 border-b-2 border-dashed border-white/10 pb-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px_7px_9px_8px] border border-white/10 bg-white/[0.06]">
              <GitMerge className="h-4 w-4 text-white" />
            </span>
            <div>
              <h4 className="font-display text-sm font-bold text-white">
                Single-Incident Clusters ({data.single_incident_clusters.length})
              </h4>
              <p className="text-xs text-slate-400">
                Several reports of ONE leak — grouped for single response, not a recurring root cause.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-3 lg:max-h-[calc(100vh-19rem)] lg:overflow-y-auto lg:pr-1.5">
            {data.single_incident_clusters.length === 0 ? (
              <p className="text-xs text-slate-400">No single-incident burst clusters detected.</p>
            ) : (
              data.single_incident_clusters.map((cl) => (
                <div
                  key={cl.cluster_id}
                  className="rounded-[12px_9px_14px_10px] border-[1.5px] border-white/10 bg-[#111226] p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      {cl.locality} · {cl.cluster_id}
                    </span>
                    <span className="rounded-md border border-white/10 bg-[#0E0F21] px-2 py-0.5 font-mono text-xs font-semibold text-white">
                      {cl.incident_count} reports /{" "}
                      {cl.time_span_days === 0 ? "Same day" : `${cl.time_span_days}d`}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-400">{cl.note}</p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {(cl.cited_cases || []).map((c) => (
                      <span
                        key={c.grievance_id}
                        className="rounded border border-white/10 bg-[#0E0F21] px-2 py-0.5 font-mono text-xs text-slate-200"
                      >
                        {c.grievance_id} ({c.date})
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Right: Recurring Post-Repair Hotspots (sticky, no inner scroll, content height only) */}
        <section className="rounded-[16px_12px_18px_13px] border-2 border-emerald-500/40 bg-[#0E0F21] p-5 shadow-[0_10px_28px_-14px_rgba(16,185,129,0.2)] lg:sticky lg:top-[84px]">
          <div className="flex items-center gap-2 border-b-2 border-dashed border-emerald-500/25 pb-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px_7px_9px_8px] border border-emerald-500/30 bg-emerald-500/15">
              <TrendingUp className="h-4 w-4 text-emerald-300" />
            </span>
            <div>
              <h4 className="font-display text-sm font-bold text-white">
                Recurring Hotspots &amp; Root-Cause Proposals ({data.recurring_hotspots.length})
              </h4>
              <p className="text-xs text-slate-400">
                Separate leaks/repairs returning months apart after earlier fixes.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-4">
            {data.recurring_hotspots.length === 0 ? (
              <p className="text-xs text-slate-400">No recurring post-repair hotspots detected.</p>
            ) : (
              data.recurring_hotspots.map((hs) => {
                const prop = hs.preventive_inspection_proposal || {};
                const approved = prop.status === "APPROVED_BY_OFFICER";
                return (
                  <div
                    key={hs.hotspot_id}
                    className="rounded-[13px_10px_15px_11px] border-[1.5px] border-emerald-500/35 bg-emerald-500/10 p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white">
                        {hs.locality} · {hs.hotspot_id}
                      </span>
                      <span className="rounded-md border border-emerald-500/30 bg-[#0E0F21] px-2 py-0.5 font-mono text-xs font-semibold text-emerald-300">
                        {hs.incident_count} cycles / {hs.time_span_days}d
                      </span>
                    </div>

                    <p className="mt-2 leading-relaxed text-slate-200">
                      <strong className="text-white">Possible Root Cause: </strong>
                      {hs.possible_root_cause}
                    </p>

                    <div className="mt-2.5 flex items-start gap-2 rounded-[10px_8px_11px_9px] border-[1.5px] border-amber-500/35 bg-amber-500/15 px-3 py-2 text-xs text-amber-200">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                      <span>{hs.uncertainty_note}</span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {(hs.cited_cases || []).map((c) => (
                        <span
                          key={c.grievance_id}
                          className="rounded border border-white/10 bg-[#0E0F21] px-2 py-0.5 font-mono text-xs text-slate-200"
                        >
                          {c.grievance_id} · {c.date} · {c.category} ({c.prior_status})
                        </span>
                      ))}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-emerald-500/30 pt-3">
                      <span className="text-xs font-medium text-slate-200">
                        {prop.action}
                      </span>
                      {approved ? (
                        <span className="inline-flex items-center gap-1 rounded-[9px_7px_10px_8px] border border-emerald-500/50 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approved ({prop.approved_by})
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === hs.hotspot_id}
                          onClick={() => handleApprove(hs.hotspot_id)}
                          className="inline-flex items-center gap-1.5 rounded-[9px_7px_10px_8px] border-2 border-emerald-500/50 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 disabled:opacity-50"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {busyId === hs.hotspot_id ? "Approving..." : "Approve Preventive Inspection"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
