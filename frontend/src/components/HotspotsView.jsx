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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8EE] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(16,43,67,0.04)]">
        <div>
          <h3 className="font-display text-base font-semibold text-[#102B43]">
            Recurring Hotspots &amp; Possible Root Causes
          </h3>
          <p className="mt-0.5 text-xs text-[#667786]">
            Separates one-time burst clusters from recurring post-repair infrastructure faults.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E2E8EE] bg-[#F5F8FA] px-3 text-xs font-semibold text-[#102B43] hover:bg-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Analysis
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-[#C6284B]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Left: Single-Incident Burst Clusters */}
        <section className="rounded-xl border border-[#E2E8EE] bg-white p-5 shadow-[0_1px_2px_rgba(16,43,67,0.04)]">
          <div className="flex items-center gap-2 border-b border-[#E2E8EE] pb-3">
            <GitMerge className="h-4 w-4 text-[#102B43]" />
            <div>
              <h4 className="font-display text-sm font-semibold text-[#102B43]">
                Single-Incident Clusters ({data.single_incident_clusters.length})
              </h4>
              <p className="text-[11px] text-[#667786]">
                Several reports of ONE leak — grouped for single response, not a recurring root cause.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {data.single_incident_clusters.length === 0 ? (
              <p className="text-xs text-[#667786]">No single-incident burst clusters detected.</p>
            ) : (
              data.single_incident_clusters.map((cl) => (
                <div
                  key={cl.cluster_id}
                  className="rounded-lg border border-[#E2E8EE] bg-[#F5F8FA]/70 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#102B43]">
                      {cl.locality} · {cl.cluster_id}
                    </span>
                    <span className="rounded border border-[#CBD5E1] bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-[#102B43]">
                      {cl.incident_count} reports / {cl.time_span_days}d
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-[#667786]">{cl.note}</p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {(cl.cited_cases || []).map((c) => (
                      <span
                        key={c.grievance_id}
                        className="rounded border border-[#E2E8EE] bg-white px-2 py-0.5 font-mono text-[10px] text-[#172B3A]"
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

        {/* Right: Recurring Post-Repair Hotspots */}
        <section className="rounded-xl border border-[#E2E8EE] bg-white p-5 shadow-[0_1px_2px_rgba(16,43,67,0.04)]">
          <div className="flex items-center gap-2 border-b border-[#E2E8EE] pb-3">
            <TrendingUp className="h-4 w-4 text-[#10866B]" />
            <div>
              <h4 className="font-display text-sm font-semibold text-[#102B43]">
                Recurring Hotspots &amp; Root-Cause Proposals ({data.recurring_hotspots.length})
              </h4>
              <p className="text-[11px] text-[#667786]">
                Separate leaks/repairs returning months apart after earlier fixes.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-4">
            {data.recurring_hotspots.length === 0 ? (
              <p className="text-xs text-[#667786]">No recurring post-repair hotspots detected.</p>
            ) : (
              data.recurring_hotspots.map((hs) => {
                const prop = hs.preventive_inspection_proposal || {};
                const approved = prop.status === "APPROVED_BY_OFFICER";
                return (
                  <div
                    key={hs.hotspot_id}
                    className="rounded-lg border border-[#10866B]/30 bg-[#10866B]/5 p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#102B43]">
                        {hs.locality} · {hs.hotspot_id}
                      </span>
                      <span className="rounded border border-[#10866B]/30 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-[#10866B]">
                        {hs.incident_count} cycles / {hs.time_span_days}d
                      </span>
                    </div>

                    <p className="mt-2 leading-relaxed text-[#172B3A]">
                      <strong className="text-[#102B43]">Possible Root Cause: </strong>
                      {hs.possible_root_cause}
                    </p>

                    <div className="mt-2 flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50/80 px-2.5 py-2 text-[11px] text-[#92400E]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                      <span>{hs.uncertainty_note}</span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {(hs.cited_cases || []).map((c) => (
                        <span
                          key={c.grievance_id}
                          className="rounded border border-[#E2E8EE] bg-white px-2 py-0.5 font-mono text-[10px] text-[#172B3A]"
                        >
                          {c.grievance_id} · {c.date} · {c.category} ({c.prior_status})
                        </span>
                      ))}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#10866B]/20 pt-3">
                      <span className="text-[11px] font-medium text-[#172B3A]">
                        {prop.action}
                      </span>
                      {approved ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#10866B] px-3 py-1.5 text-[11px] font-semibold text-white">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approved ({prop.approved_by})
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === hs.hotspot_id}
                          onClick={() => handleApprove(hs.hotspot_id)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#2A835F] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#216B4D] disabled:opacity-50"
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
