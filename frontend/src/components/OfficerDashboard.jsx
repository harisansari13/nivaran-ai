import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  GitMerge,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Wrench,
  X,
} from "lucide-react";
import { api } from "../api";
import {
  CIVIC_EASE,
  DisplacementButton,
  StatusBadge,
} from "./ui/Primitives";

const kpiGridVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.04 },
  },
};

const kpiItemVariants = {
  hidden: { opacity: 0, y: 8 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.24, ease: CIVIC_EASE },
  },
};

const cardClass =
  "rounded-2xl border border-[#E7E5E0] bg-white shadow-[0_1px_3px_rgba(24,34,48,0.04),0_6px_20px_-10px_rgba(24,34,48,0.06)]";

export default function OfficerDashboard({
  grievances,
  departments,
  incidents,
  analytics,
  onRefresh,
  onOpenTrace,
}) {
  const [filterPolicy, setFilterPolicy] = useState("ALL");
  const [actionBanner, setActionBanner] = useState(null);
  const [assignDrafts, setAssignDrafts] = useState({});

  const kpis = analytics?.kpis || {};
  const slaAlerts = analytics?.sla_alerts || [];
  const multiClusters = (incidents || []).filter(
    (c) => (c.linked_grievances || []).length > 0
  );

  const filtered = grievances.filter((g) => {
    if (filterPolicy === "HUMAN_REVIEW")
      return g.status === "HUMAN_REVIEW" || g.status === "DISPUTED_REOPENED";
    if (filterPolicy === "SENSITIVE") return g.sensitive;
    if (filterPolicy === "SLA_ALERT") return g.sla_breach_risk;
    if (filterPolicy === "AUTO_RESOLVED") return g.status === "AUTO_RESOLVED";
    return true;
  });

  const showBanner = (type, text) => {
    setActionBanner({ type, text });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleStatusChange = async (grievanceId, status, aiAutoClosed = false) => {
    setActionBanner(null);
    try {
      const res = await api.updateStatus(grievanceId, {
        status,
        officer_name: aiAutoClosed ? "ai_auto_closer_test" : "District Review Officer",
        ai_auto_closed: aiAutoClosed,
        resolution_text:
          status === "RESOLVED"
            ? "Verified & resolved by District Review Officer."
            : undefined,
      });
      const updatedStatus = res?.grievance?.status || status;
      showBanner("success", `Updated ${grievanceId} — Status: ${updatedStatus}.`);
      onRefresh();
    } catch (err) {
      if (err.status === 403 || aiAutoClosed) {
        showBanner(
          "blocked",
          "Policy Guardrail Blocked (403): Sensitive case cannot be auto-closed"
        );
      } else {
        showBanner("blocked", `Action Failed: ${err.message}`);
      }
      onRefresh();
    }
  };

  const handleAssign = async (g) => {
    const draft = assignDrafts[g.grievance_id] || {
      department_id: g.department_id,
      assigned_officer: g.assigned_officer,
    };
    setActionBanner(null);
    try {
      const res = await api.assignGrievance(g.grievance_id, {
        department_id: draft.department_id,
        assigned_officer: draft.assigned_officer,
        officer_name: "District Nodal Officer",
      });
      const updatedStatus = res?.grievance?.status || g.status;
      showBanner(
        "success",
        `Assigned ${g.grievance_id} to ${draft.department_id} (${draft.assigned_officer}) — Status: ${updatedStatus}.`
      );
      onRefresh();
    } catch (err) {
      showBanner("blocked", `Assignment Failed: ${err.message}`);
    }
  };

  const handleCreateWorkOrder = async (grievanceId) => {
    setActionBanner(null);
    try {
      const res = await api.createWorkOrder({
        grievance_id: grievanceId,
        action_type: "OFFICER_DISPATCH",
        officer_name: "District Nodal Officer",
      });
      showBanner(
        "success",
        `Mock Work-Order ${res.work_order.work_order_id} dispatched to ${res.work_order.mock_webhook_id} — Status: ${res.work_order.status}.`
      );
      onRefresh();
    } catch (err) {
      showBanner("blocked", `Work-Order Failed: ${err.message}`);
    }
  };

  const handleConfirmIncident = async (incidentId) => {
    setActionBanner(null);
    try {
      const res = await api.confirmIncident(incidentId, {
        status: "CONFIRMED",
        officer_name: "District Nodal Officer",
      });
      const updatedStatus = res?.incident?.status || "CONFIRMED";
      showBanner(
        "success",
        `Incident cluster ${incidentId} updated — Status: ${updatedStatus} (individual ticket IDs preserved).`
      );
      onRefresh();
    } catch (err) {
      showBanner("blocked", `Cluster Confirmation Failed: ${err.message}`);
    }
  };

  const kpiCards = [
    {
      label: "Active Review",
      val: kpis.human_review_queue ?? 0,
      valColor: "text-[#182230]",
      accent: "bg-[#182230]/25",
    },
    {
      label: "Auto Resolved",
      val: kpis.auto_resolved_count ?? 0,
      valColor: "text-[#182230]",
      accent: "bg-[#0F766E]/45",
    },
    {
      label: "Sensitive",
      val: kpis.sensitive_cases ?? 0,
      valColor: "text-rose-700",
      accent: "bg-rose-500/45",
    },
    {
      label: "SLA Risk",
      val: kpis.sla_alerts_count ?? 0,
      valColor: "text-amber-700",
      accent: "bg-amber-500/45",
    },
    {
      label: "Clusters",
      val: kpis.incident_clusters_count ?? 0,
      valColor: "text-[#182230]",
      accent: "bg-[#0F766E]/35",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Dismissible Action Banner */}
      <AnimatePresence>
        {actionBanner && (
          <motion.div
            key="officer-action-banner"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: CIVIC_EASE }}
            role="alert"
            className={`sticky top-20 z-20 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold shadow-md ${
              actionBanner.type === "blocked"
                ? "border-rose-300 bg-rose-50 text-rose-900"
                : "border-emerald-300 bg-emerald-50 text-emerald-900"
            }`}
          >
            <div className="flex items-center gap-2.5">
              {actionBanner.type === "blocked" ? (
                <ShieldAlert className="h-4.5 w-4.5 shrink-0 text-rose-600" />
              ) : (
                <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-700" />
              )}
              <span>{actionBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              aria-label="Dismiss alert"
              className="inline-flex items-center gap-1 rounded-md border border-[#E7E5E0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#182230] hover:bg-[#F2F1EC]"
            >
              <X className="h-3.5 w-3.5" /> Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Clean Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E7E5E0] pb-5">
        <h2 className="font-display text-2xl font-bold tracking-normal text-[#182230] sm:text-3xl">
          Officer Review Queue
        </h2>
        <DisplacementButton type="button" variant="secondary" onClick={onRefresh}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </DisplacementButton>
      </div>

      {/* Calm Executive 5-Card KPI Strip */}
      <motion.div
        variants={kpiGridVariants}
        initial="hidden"
        animate="visible"
        className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        {kpiCards.map((tile) => (
          <motion.div
            key={tile.label}
            variants={kpiItemVariants}
            whileHover={{ y: -1.5 }}
            transition={{ duration: 0.16, ease: CIVIC_EASE }}
            className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E7E5E0] bg-white p-5 shadow-[0_1px_3px_rgba(24,34,48,0.04),0_6px_20px_-10px_rgba(24,34,48,0.06)]"
          >
            <div className="text-xs font-medium text-[#57534E]">{tile.label}</div>
            <div
              className={`mt-3 font-mono text-3xl font-bold tracking-normal tabular-nums ${tile.valColor}`}
            >
              {tile.val}
            </div>
            <div className={`absolute inset-x-0 bottom-0 h-[2px] ${tile.accent}`} />
          </motion.div>
        ))}
      </motion.div>

      {/* SLA Breach Alerts & Incident Clusters */}
      {(slaAlerts.length > 0 || multiClusters.length > 0) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {slaAlerts.length > 0 && (
            <section className={`p-5 ${cardClass}`}>
              <div className="border-b border-[#E7E5E0] pb-3.5">
                <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-normal text-[#182230]">
                  <AlertOctagon className="h-4 w-4 text-amber-600" />
                  SLA Breach Alerts ({slaAlerts.length})
                </h3>
              </div>
              <div className="mt-3.5 space-y-2.5">
                {slaAlerts.slice(0, 4).map((a) => (
                  <div
                    key={a.grievance_id}
                    className="rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span className="font-mono tabular-nums text-[#182230]">
                        {a.grievance_id} · {a.taluka}
                      </span>
                      <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        SLA Risk
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-[#57534E]">
                      {a.sla_alert_reason}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {multiClusters.length > 0 && (
            <section
              className={`p-5 ${cardClass} ${
                slaAlerts.length === 0 ? "lg:col-span-2" : ""
              }`}
            >
              <div className="border-b border-[#E7E5E0] pb-3.5">
                <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-normal text-[#182230]">
                  <GitMerge className="h-4 w-4 text-[#0F766E]" />
                  Incident Clusters
                </h3>
              </div>
              <div className="mt-3.5 space-y-2.5">
                {multiClusters.slice(0, 4).map((cl) => (
                  <div
                    key={cl.incident_id}
                    className="rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold tabular-nums text-[#182230]">
                        {cl.incident_id} · {cl.broad_location_taluka} ({cl.ticket_count}{" "}
                        ticket{cl.ticket_count === 1 ? "" : "s"})
                      </span>
                      {cl.status !== "CONFIRMED" ? (
                        <DisplacementButton
                          type="button"
                          variant="secondary"
                          className="px-2.5 py-1 text-[11px]"
                          onClick={() => handleConfirmIncident(cl.incident_id)}
                        >
                          Confirm Cluster
                        </DisplacementButton>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Confirmed
                        </span>
                      )}
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {(cl.linked_grievances || []).map((m) => (
                        <span
                          key={m.grievance_id}
                          className="rounded-md border border-[#E7E5E0] bg-white px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#57534E]"
                        >
                          {m.grievance_id}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7E5E0] bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(24,34,48,0.03)]">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            ["ALL", "All Grievances"],
            ["HUMAN_REVIEW", "Human Review / Disputed"],
            ["SENSITIVE", "Sensitive / Identity Hidden"],
            ["SLA_ALERT", "SLA Breach Risk"],
            ["AUTO_RESOLVED", "Auto Resolved"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterPolicy(key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium tracking-normal transition ${
                filterPolicy === key
                  ? "border border-[#0F766E]/30 bg-[#F2F1EC] font-semibold text-[#0F766E]"
                  : "border border-transparent bg-transparent text-[#57534E] hover:bg-[#F2F1EC]/60 hover:text-[#182230]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="ml-auto font-mono text-[11px] font-medium text-[#57534E] tabular-nums">
          Showing {filtered.length} of {grievances.length}
        </span>
      </div>

      {/* Streamlined Grievance Review Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D6D3CD] bg-white p-12 text-center text-sm text-[#57534E]">
          No grievances match this filter yet. Submit one from the Citizen Intake tab.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((g) => {
            const draft = assignDrafts[g.grievance_id] || {
              department_id: g.department_id,
              assigned_officer: g.assigned_officer,
            };
            const conf = Number(g.ai_confidence || 0);
            const isResolved =
              g.status === "RESOLVED" || g.status === "AUTO_RESOLVED";
            const railClass =
              g.sensitive || g.status === "DISPUTED_REOPENED"
                ? "bg-rose-500"
                : g.sla_breach_risk
                ? "bg-amber-500"
                : isResolved
                ? "bg-[#0F766E]"
                : "bg-[#0F766E]/70";

            return (
              <article
                key={g.grievance_id}
                className={`relative overflow-hidden p-5 pl-6 ${cardClass}`}
              >
                <div
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 w-[3px] ${railClass}`}
                />

                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E7E5E0] pb-3.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold tabular-nums text-[#182230]">
                        {g.grievance_id}
                      </span>
                      <StatusBadge status={g.status} />
                      <span className="rounded-md border border-[#E7E5E0] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#182230]">
                        P {g.priority_score}
                      </span>
                      {g.sensitive && (
                        <StatusBadge status="SENSITIVE" icon={ShieldAlert} />
                      )}
                      {g.identity_hiding && (
                        <StatusBadge status="IDENTITY HIDDEN" icon={Lock} />
                      )}
                    </div>

                    <div className="mt-2 text-xs text-[#57534E]">
                      <span className="font-semibold text-[#182230]">
                        {g.category} — {g.subcategory}
                      </span>{" "}
                      · {g.broad_location_locality}, {g.broad_location_taluka} ·{" "}
                      <span
                        className={
                          g.sla_breach_risk
                            ? "font-medium text-amber-700"
                            : "text-[#57534E]"
                        }
                      >
                        {g.sla_breach_risk ? "SLA Risk" : "On Track"} ({g.sla_days}d)
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenTrace(g.grievance_id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F2F1EC] px-3 py-1.5 text-xs font-semibold text-[#182230] transition-colors hover:bg-[#E7E5E0]"
                  >
                    <Activity className="h-3.5 w-3.5 text-[#0F766E]" />
                    Inspect Trace
                  </button>
                </div>

                <div className="mt-4 grid gap-5 lg:grid-cols-12">
                  {/* Left: AI Evidence & Policy Gate */}
                  <div className="space-y-3 lg:col-span-7">
                    <div className="rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] p-3.5 text-xs text-[#57534E]">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#78716C]">
                        <span>AI-generated summary — verify before final action</span>
                        <span>
                          Sentiment:{" "}
                          <span className="font-medium text-[#182230]">
                            {g.sentiment}
                          </span>
                        </span>
                      </div>
                      <p className="leading-relaxed text-[#182230]">
                        {g.ai_summary}
                      </p>
                      <p className="mt-2.5 border-t border-[#E7E5E0] pt-2.5 text-[#57534E]">
                        <b className="text-[#182230]">Complaint:</b>{" "}
                        {g.complaint_text}
                      </p>
                      {g.resolution_text && (
                        <p className="mt-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-900">
                          <b>Resolution:</b> {g.resolution_text}
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-[#E7E5E0] bg-white p-3.5 text-xs">
                      <div className="flex items-center justify-between font-semibold text-[#182230]">
                        <span className="flex items-center gap-1.5">
                          <ShieldCheck className="h-4 w-4 text-[#0F766E]" />
                          Policy Gate Reason
                        </span>
                        <span className="font-mono text-xs font-bold tabular-nums text-[#0F766E]">
                          {(conf * 100).toFixed(0)}% conf
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#F2F1EC]">
                        <motion.div
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{ duration: 0.45, ease: CIVIC_EASE }}
                          style={{
                            width: `${Math.round(conf * 100)}%`,
                            transformOrigin: "left",
                          }}
                          className={`h-full rounded-full ${
                            conf >= 0.85 ? "bg-[#0F766E]" : "bg-amber-500"
                          }`}
                        />
                      </div>
                      <p className="mt-2 leading-relaxed text-[#57534E]">
                        {g.policy_gate_reason}
                      </p>
                    </div>

                    {(g.retrieved_case_ids || []).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#57534E]">
                        <span className="font-medium">RAG Precedents:</span>
                        {g.retrieved_case_ids.map((cid) => (
                          <button
                            key={cid}
                            type="button"
                            onClick={() => onOpenTrace(g.grievance_id)}
                            title="Inspect trace with retrieved precedent ID"
                            className="rounded-md border border-[#E7E5E0] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#182230] transition hover:bg-[#F2F1EC]"
                          >
                            {cid}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Right: Officer Controls & Routing */}
                  <div className="flex flex-col justify-between space-y-3.5 rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] p-4 text-xs lg:col-span-5">
                    <div className="space-y-2.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#57534E]">
                        Officer Controls
                      </div>
                      <select
                        value={draft.department_id}
                        onChange={(e) =>
                          setAssignDrafts({
                            ...assignDrafts,
                            [g.grievance_id]: {
                              ...draft,
                              department_id: e.target.value,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-[#E2DFD7] bg-white px-2.5 py-2 text-xs text-[#182230] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                      >
                        {departments.map((d) => (
                          <option key={d.department_id} value={d.department_id}>
                            {d.department_id} · {d.department_name}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={draft.assigned_officer}
                          onChange={(e) =>
                            setAssignDrafts({
                              ...assignDrafts,
                              [g.grievance_id]: {
                                ...draft,
                                assigned_officer: e.target.value,
                              },
                            })
                          }
                          className="flex-1 rounded-lg border border-[#E2DFD7] bg-white px-2.5 py-2 text-xs text-[#182230] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                        />
                        <DisplacementButton
                          type="button"
                          variant="primary"
                          onClick={() => handleAssign(g)}
                        >
                          <UserCheck className="h-3.5 w-3.5" /> Assign
                        </DisplacementButton>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 border-t border-[#E7E5E0] pt-3">
                      <DisplacementButton
                        type="button"
                        variant="secondary"
                        onClick={() => handleCreateWorkOrder(g.grievance_id)}
                      >
                        <Wrench className="h-3.5 w-3.5" /> Mock Work-Order
                      </DisplacementButton>
                      <DisplacementButton
                        type="button"
                        variant="secondary"
                        onClick={() =>
                          handleStatusChange(g.grievance_id, "IN_PROGRESS")
                        }
                      >
                        Mark In-Progress
                      </DisplacementButton>
                      <DisplacementButton
                        type="button"
                        onClick={() =>
                          handleStatusChange(g.grievance_id, "RESOLVED", false)
                        }
                        className="border border-[#0F766E] bg-[#0F766E] text-white shadow-sm hover:bg-[#0D625B]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Officer Resolve
                      </DisplacementButton>
                      {g.sensitive && (
                        <DisplacementButton
                          type="button"
                          variant="dangerOutline"
                          onClick={() =>
                            handleStatusChange(
                              g.grievance_id,
                              "AUTO_RESOLVED",
                              true
                            )
                          }
                        >
                          <ShieldAlert className="h-3.5 w-3.5" /> Test AI Auto-Close Block
                        </DisplacementButton>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
