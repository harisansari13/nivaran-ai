import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  GitMerge,
  Info,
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
  AnimatedTooltip,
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
  "rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(15,23,42,0.08)]";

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

  const totalLive = Math.max(1, Number(kpis.total_live_grievances || 0));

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
      label: "Active Review Workload",
      val: kpis.human_review_queue ?? 0,
      sub: `of ${kpis.total_live_grievances ?? 0} live tickets`,
      icon: ClipboardList,
      badgeBg: "bg-sky-50 border-sky-200 text-sky-700",
      valColor: "text-slate-900",
      barColor: "bg-sky-600",
      pct: Math.min(100, Math.round(((kpis.human_review_queue ?? 0) / totalLive) * 100)) || 12,
      tip: "Includes grievances in HUMAN_REVIEW or DISPUTED_REOPENED requiring human officer verification.",
    },
    {
      label: "Auto Resolved",
      val: kpis.auto_resolved_count ?? 0,
      sub: "auto-closed via SOP",
      icon: CheckCircle2,
      badgeBg: "bg-emerald-50 border-emerald-200 text-emerald-700",
      valColor: "text-emerald-700",
      barColor: "bg-emerald-600",
      pct: Math.min(100, Math.round(((kpis.auto_resolved_count ?? 0) / totalLive) * 100)) || 8,
      tip: "Non-sensitive cases with auto_resolution_allowed=true, confidence >= 0.85, and no SLA breach risk.",
    },
    {
      label: "Sensitive Protected",
      val: kpis.sensitive_cases ?? 0,
      sub: "PII & locality masked",
      icon: Lock,
      badgeBg: "bg-rose-50 border-rose-200 text-rose-700",
      valColor: "text-rose-700",
      barColor: "bg-rose-600",
      pct: Math.min(100, Math.round(((kpis.sensitive_cases ?? 0) / totalLive) * 100)) || 8,
      tip: "Locked by deterministic Category Master guardrail; never eligible for AI auto-closure.",
    },
    {
      label: "SLA Breach Risk",
      val: kpis.sla_alerts_count ?? 0,
      sub: "exceeds demo SLA",
      icon: AlertTriangle,
      badgeBg: "bg-amber-50 border-amber-200 text-amber-700",
      valColor: "text-amber-700",
      barColor: "bg-amber-500",
      pct: Math.min(100, Math.round(((kpis.sla_alerts_count ?? 0) / totalLive) * 100)) || 10,
      tip: "Flagged when historical duration exceeds demo SLA days, chronic recurrence is detected, or disputed.",
    },
    {
      label: "Incident Clusters",
      val: kpis.incident_clusters_count ?? 0,
      sub: "7d geo-temporal",
      icon: GitMerge,
      badgeBg: "bg-sky-50 border-sky-200 text-sky-700",
      valColor: "text-sky-800",
      barColor: "bg-sky-600",
      pct: Math.min(100, Math.round(((kpis.incident_clusters_count ?? 0) / totalLive) * 100)) || 15,
      tip: "Geo-temporal groups (7d window, cosine >= 0.82). Individual grievance IDs are always preserved.",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Sticky High-Contrast Dismissible Action Banner */}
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
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
            >
              <X className="h-3.5 w-3.5" /> Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Editorial Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200/90 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-700">
            02 / DISTRICT COMMAND CENTER · GUARDRAILS &amp; ESCALATIONS
          </span>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-[-0.015em] text-slate-900 sm:text-3xl">
            Officer Review &amp; Routing Queue
          </h2>
        </div>
        <div className="shrink-0">
          <DisplacementButton type="button" variant="secondary" onClick={onRefresh}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Queue
          </DisplacementButton>
        </div>
      </div>

      {/* Uniform 5-Card KPI Bento Row (Mount-Only Stagger) */}
      <motion.div
        variants={kpiGridVariants}
        initial="hidden"
        animate="visible"
        className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        {kpiCards.map((tile) => {
          const Icon = tile.icon;
          return (
            <motion.div
              key={tile.label}
              variants={kpiItemVariants}
              whileHover={{ y: -2 }}
              transition={{ duration: 0.16, ease: CIVIC_EASE }}
              className={`relative flex h-full flex-col justify-between overflow-hidden p-5 ${cardClass}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${tile.badgeBg}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                    {tile.label}
                  </span>
                </div>
                <AnimatedTooltip content={tile.tip}>
                  <Info className="h-3.5 w-3.5 shrink-0 cursor-help text-slate-400 hover:text-slate-700" />
                </AnimatedTooltip>
              </div>

              <div
                className={`mt-4 font-mono text-3xl font-bold tracking-[-0.015em] tabular-nums ${tile.valColor}`}
              >
                {tile.val}
              </div>

              <div className="mt-2 font-mono text-[11px] text-slate-500 tabular-nums">
                {tile.sub}
              </div>

              {/* 3px colored bottom accent strip */}
              <div className="absolute inset-x-0 bottom-0 h-[3px] bg-slate-100">
                <div
                  className={`h-full transition-all duration-500 ${tile.barColor}`}
                  style={{ width: `${tile.pct}%` }}
                />
              </div>
            </motion.div>
          );
        })}
      </motion.div>

      {/* SLA Alerts & Geo-Temporal Incident Clusters Bento */}
      {(slaAlerts.length > 0 || multiClusters.length > 0) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {slaAlerts.length > 0 && (
            <section className={`p-5 ${cardClass} border-amber-200/90`}>
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
                <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-[-0.015em] text-slate-900">
                  <AlertOctagon className="h-4 w-4 text-amber-600" />
                  Predictive SLA &amp; Escalation Alerts ({slaAlerts.length})
                </h3>
                <AnimatedTooltip content="SLA thresholds use synthetic HackFusion 4.0 demo values from grievance_category_master.csv.">
                  <span className="cursor-help rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                    DEMO SLA
                  </span>
                </AnimatedTooltip>
              </div>
              <div className="mt-3.5 space-y-2.5">
                {slaAlerts.slice(0, 4).map((a) => (
                  <div
                    key={a.grievance_id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span className="font-mono tabular-nums text-slate-900">
                        {a.grievance_id} · {a.taluka}
                      </span>
                      <span className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-rose-800">
                        SLA BREACH RISK
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-slate-600">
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
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
                <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-[-0.015em] text-slate-900">
                  <GitMerge className="h-4 w-4 text-sky-700" />
                  Geo-Temporal Incident Clusters (Zero Silent Drops)
                </h3>
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  7d · cos ≥ 0.82
                </span>
              </div>
              <div className="mt-3.5 space-y-2.5">
                {multiClusters.slice(0, 4).map((cl) => (
                  <div
                    key={cl.incident_id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold tabular-nums text-slate-900">
                        {cl.incident_id} · {cl.broad_location_taluka} ({cl.ticket_count}{" "}
                        ticket{cl.ticket_count === 1 ? "" : "s"})
                      </span>
                      {cl.status !== "CONFIRMED" ? (
                        <DisplacementButton
                          type="button"
                          variant="cyan"
                          className="px-2.5 py-1 text-[11px]"
                          onClick={() => handleConfirmIncident(cl.incident_id)}
                        >
                          Confirm Cluster
                        </DisplacementButton>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                          ✓ CONFIRMED
                        </span>
                      )}
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {(cl.linked_grievances || []).map((m) => (
                        <span
                          key={m.grievance_id}
                          className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] tabular-nums text-sky-800"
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-2.5 shadow-2xs">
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
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold tracking-normal transition ${
                filterPolicy === key
                  ? "border border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border border-transparent bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="ml-auto font-mono text-[11px] font-medium text-slate-500 tabular-nums">
          Showing {filtered.length} of {grievances.length}
        </span>
      </div>

      {/* High-Craft Officer Grievance Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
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
                : isResolved
                ? "bg-emerald-600"
                : g.sla_breach_risk
                ? "bg-amber-500"
                : "bg-sky-600";

            return (
              <article
                key={g.grievance_id}
                className={`relative overflow-hidden p-5 pl-6 ${cardClass} ${
                  g.sensitive ? "border-rose-200" : ""
                }`}
              >
                {/* 3px Vertical Status Accent Rail */}
                <div
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 w-[3px] ${railClass}`}
                />

                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                        {g.grievance_id}
                      </span>
                      <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-sky-800">
                        {g.original_language}
                      </span>
                      <StatusBadge status={g.status} />
                      <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-slate-800">
                        P {g.priority_score}
                      </span>
                      {g.sensitive && (
                        <StatusBadge status="SENSITIVE" icon={ShieldAlert} />
                      )}
                      {g.identity_hiding && (
                        <StatusBadge status="IDENTITY HIDDEN" icon={Lock} />
                      )}
                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tabular-nums ${
                          g.sla_breach_risk
                            ? "border-amber-200 bg-amber-50 text-amber-800"
                            : "border-emerald-200 bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        {g.sla_breach_risk ? "SLA BREACH RISK" : "SLA ON TRACK"} ·{" "}
                        {g.sla_days}d demo
                      </span>
                    </div>

                    <div className="mt-2 text-xs font-semibold text-slate-800">
                      <span className="font-mono text-sky-800">{g.category_id}</span> ·{" "}
                      {g.category} — {g.subcategory}{" "}
                      <span className="font-normal text-slate-500">
                        · {g.broad_location_locality}, {g.broad_location_taluka}
                      </span>
                      {g.incident_id && (
                        <span className="ml-2 font-mono text-[11px] font-semibold text-slate-500">
                          [{g.incident_id}]
                        </span>
                      )}
                    </div>
                  </div>

                  <DisplacementButton
                    type="button"
                    variant="cyan"
                    onClick={() => onOpenTrace(g.grievance_id)}
                  >
                    <Activity className="h-3.5 w-3.5" /> Inspect Trace
                  </DisplacementButton>
                </div>

                <div className="mt-4 grid gap-5 lg:grid-cols-12">
                  {/* Left: AI Evidence & Policy Gate Column */}
                  <div className="space-y-3 lg:col-span-7">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-800">
                          AI Recommendation · Not Verified Fact
                        </span>
                        <span className="font-mono text-[10px] font-semibold uppercase text-slate-500">
                          Sentiment: <span className="text-slate-900">{g.sentiment}</span>
                        </span>
                      </div>
                      <p className="leading-relaxed text-slate-900">
                        {g.ai_summary}
                      </p>
                      <p className="mt-2.5 border-t border-slate-200 pt-2.5 text-slate-600">
                        <b className="text-slate-800">Complaint:</b>{" "}
                        {g.complaint_text}
                      </p>
                      {g.resolution_text && (
                        <p className="mt-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-900">
                          <b>Resolution:</b> {g.resolution_text}
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                      <div className="flex items-center justify-between font-semibold text-slate-900">
                        <span className="flex items-center gap-1.5">
                          <ShieldCheck className="h-4 w-4 text-emerald-700" />
                          Policy Gate Reason
                        </span>
                        <span className="font-mono text-xs font-bold tabular-nums text-emerald-700">
                          {(conf * 100).toFixed(0)}% conf
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <motion.div
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{ duration: 0.45, ease: CIVIC_EASE }}
                          style={{
                            width: `${Math.round(conf * 100)}%`,
                            transformOrigin: "left",
                          }}
                          className={`h-full rounded-full ${
                            conf >= 0.85 ? "bg-emerald-600" : "bg-amber-500"
                          }`}
                        />
                      </div>
                      <p className="mt-2 leading-relaxed text-slate-600">
                        {g.policy_gate_reason}
                      </p>
                    </div>

                    {(g.retrieved_case_ids || []).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider">
                          RAG Precedents:
                        </span>
                        {g.retrieved_case_ids.map((cid) => (
                          <button
                            key={cid}
                            type="button"
                            onClick={() => onOpenTrace(g.grievance_id)}
                            title="Inspect trace with retrieved precedent ID"
                            className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] tabular-nums text-sky-800 transition hover:border-sky-300 hover:bg-sky-100"
                          >
                            {cid}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Right: Officer Controls & Routing Panel */}
                  <div className="flex flex-col justify-between space-y-3.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs lg:col-span-5">
                    <div className="space-y-2.5">
                      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                        Officer Controls &amp; Routing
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
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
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
                          className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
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

                    <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3">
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
                        variant="emerald"
                        onClick={() =>
                          handleStatusChange(g.grievance_id, "RESOLVED", false)
                        }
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
