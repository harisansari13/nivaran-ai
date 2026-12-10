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
  DisplacementButton,
  StatusBadge,
} from "./ui/Primitives";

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
      iconColor: "text-sky-400",
      valColor: "text-[#F4F4F5]",
      barColor: "bg-sky-400",
      pct: Math.min(100, Math.round(((kpis.human_review_queue ?? 0) / totalLive) * 100)) || 12,
      tip: "Includes grievances in HUMAN_REVIEW or DISPUTED_REOPENED requiring human officer verification.",
    },
    {
      label: "Auto Resolved",
      val: kpis.auto_resolved_count ?? 0,
      sub: "auto-closed via SOP",
      icon: CheckCircle2,
      iconColor: "text-emerald-400",
      valColor: "text-emerald-400",
      barColor: "bg-emerald-400",
      pct: Math.min(100, Math.round(((kpis.auto_resolved_count ?? 0) / totalLive) * 100)) || 8,
      tip: "Non-sensitive cases with auto_resolution_allowed=true, confidence >= 0.85, and no SLA breach risk.",
    },
    {
      label: "Sensitive Protected",
      val: kpis.sensitive_cases ?? 0,
      sub: "PII & locality masked",
      icon: Lock,
      iconColor: "text-rose-400",
      valColor: "text-rose-400",
      barColor: "bg-rose-500",
      pct: Math.min(100, Math.round(((kpis.sensitive_cases ?? 0) / totalLive) * 100)) || 8,
      tip: "Locked by deterministic Category Master guardrail; never eligible for AI auto-closure.",
    },
    {
      label: "SLA Breach Risk",
      val: kpis.sla_alerts_count ?? 0,
      sub: "exceeds demo SLA",
      icon: AlertTriangle,
      iconColor: "text-amber-400",
      valColor: "text-amber-400",
      barColor: "bg-amber-400",
      pct: Math.min(100, Math.round(((kpis.sla_alerts_count ?? 0) / totalLive) * 100)) || 10,
      tip: "Flagged when historical duration exceeds demo SLA days, chronic recurrence is detected, or disputed.",
    },
    {
      label: "Incident Clusters",
      val: kpis.incident_clusters_count ?? 0,
      sub: "7d geo-temporal",
      icon: GitMerge,
      iconColor: "text-sky-400",
      valColor: "text-sky-300",
      barColor: "bg-gradient-to-r from-sky-400 to-emerald-400",
      pct: Math.min(100, Math.round(((kpis.incident_clusters_count ?? 0) / totalLive) * 100)) || 15,
      tip: "Geo-temporal groups (7d window, cosine >= 0.82). Individual grievance IDs are always preserved.",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Sticky Prominent Dismissible Alert Banner */}
      <AnimatePresence>
        {actionBanner && (
          <motion.div
            key="officer-action-banner"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            role="alert"
            className={`sticky top-20 z-20 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold backdrop-blur-xl ${
              actionBanner.type === "blocked"
                ? "border-rose-500/60 bg-rose-950/85 text-rose-100 shadow-[0_0_26px_rgba(244,63,94,0.28)]"
                : "border-emerald-500/50 bg-emerald-950/85 text-emerald-100 shadow-[0_0_24px_rgba(16,185,129,0.22)]"
            }`}
          >
            <div className="flex items-center gap-2.5">
              {actionBanner.type === "blocked" ? (
                <span className="relative flex h-4 w-4 shrink-0 items-center justify-center">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-50" />
                  <ShieldAlert className="relative h-4 w-4 text-rose-400" />
                </span>
              ) : (
                <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-400" />
              )}
              <span>{actionBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              aria-label="Dismiss alert"
              className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/20"
            >
              <X className="h-3.5 w-3.5" /> Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Editorial Header */}
      <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-sky-400">
            02 / DISTRICT COMMAND CENTER · GUARDRAILS &amp; ESCALATIONS
          </span>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-[-0.015em] text-[#F4F4F5] sm:text-3xl">
            Officer Review &amp; Routing Queue
          </h2>
        </div>
        <div className="shrink-0">
          <DisplacementButton type="button" variant="secondary" onClick={onRefresh}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Queue
          </DisplacementButton>
        </div>
      </div>

      {/* Uniform 5-Card KPI Bento Row */}
      <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {kpiCards.map((tile) => {
          const Icon = tile.icon;
          return (
            <motion.div
              key={tile.label}
              whileHover={{ y: -2 }}
              transition={{ duration: 0.15 }}
              className="relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.08] bg-[#11141C] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${tile.iconColor}`} />
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.11em] text-zinc-400">
                    {tile.label}
                  </span>
                </div>
                <AnimatedTooltip content={tile.tip}>
                  <Info className="h-3.5 w-3.5 shrink-0 cursor-help text-zinc-500 hover:text-zinc-200" />
                </AnimatedTooltip>
              </div>

              <div
                className={`mt-4 font-mono text-3xl font-bold tracking-[-0.015em] tabular-nums ${tile.valColor}`}
              >
                {tile.val}
              </div>

              <div className="mt-2 font-mono text-[11px] text-zinc-400 tabular-nums">
                {tile.sub}
              </div>

              {/* Slim 3px semantic accent bar along bottom edge */}
              <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/[0.05]">
                <div
                  className={`h-full transition-all duration-500 ${tile.barColor}`}
                  style={{ width: `${tile.pct}%` }}
                />
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Refined SLA Alerts & Geo-Temporal Incident Clusters Bento */}
      {(slaAlerts.length > 0 || multiClusters.length > 0) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {slaAlerts.length > 0 && (
            <section className="rounded-2xl border border-amber-500/25 bg-[#11141C] p-5 shadow-[inset_0_1px_0_rgba(245,158,11,0.18)]">
              <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-3.5">
                <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-[-0.015em] text-amber-200">
                  <AlertOctagon className="h-4 w-4 text-amber-400" />
                  Predictive SLA &amp; Escalation Alerts ({slaAlerts.length})
                </h3>
                <AnimatedTooltip content="SLA thresholds use synthetic HackFusion 4.0 demo values from grievance_category_master.csv.">
                  <span className="cursor-help rounded border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                    DEMO SLA
                  </span>
                </AnimatedTooltip>
              </div>
              <div className="mt-3.5 space-y-2.5">
                {slaAlerts.slice(0, 4).map((a) => (
                  <div
                    key={a.grievance_id}
                    className="rounded-xl border border-white/[0.07] bg-[#171B26] p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span className="font-mono tabular-nums text-[#F4F4F5]">
                        {a.grievance_id} · {a.taluka}
                      </span>
                      <span className="rounded border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-rose-300">
                        SLA BREACH RISK
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-zinc-400">
                      {a.sla_alert_reason}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {multiClusters.length > 0 && (
            <section
              className={`rounded-2xl border border-white/[0.08] bg-[#11141C] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] ${
                slaAlerts.length === 0 ? "lg:col-span-2" : ""
              }`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-3.5">
                <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-[-0.015em] text-[#F4F4F5]">
                  <GitMerge className="h-4 w-4 text-sky-400" />
                  Geo-Temporal Incident Clusters (Zero Silent Drops)
                </h3>
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  7d · cos ≥ 0.82
                </span>
              </div>
              <div className="mt-3.5 space-y-2.5">
                {multiClusters.slice(0, 4).map((cl) => (
                  <div
                    key={cl.incident_id}
                    className="rounded-xl border border-white/[0.07] bg-[#171B26] p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold tabular-nums text-[#F4F4F5]">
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
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                          ✓ CONFIRMED
                        </span>
                      )}
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {(cl.linked_grievances || []).map((m) => (
                        <span
                          key={m.grievance_id}
                          className="rounded-md border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] tabular-nums text-sky-300"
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#11141C] px-4 py-2.5">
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
                  ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border border-transparent bg-[#171B26] text-zinc-400 hover:text-zinc-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="ml-auto font-mono text-[11px] font-medium text-zinc-400 tabular-nums">
          Showing {filtered.length} of {grievances.length}
        </span>
      </div>

      {/* High-Craft Officer Grievance Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#11141C] p-12 text-center text-sm text-zinc-400">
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
                ? "bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.5)]"
                : isResolved
                ? "bg-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.4)]"
                : g.sla_breach_risk
                ? "bg-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.4)]"
                : "bg-sky-400";

            return (
              <motion.article
                key={g.grievance_id}
                layout="position"
                className={`relative overflow-hidden rounded-2xl border bg-[#11141C] p-5 pl-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] ${
                  g.sensitive ? "border-rose-500/35" : "border-white/[0.08]"
                }`}
              >
                {/* 3px Vertical Status Accent Rail */}
                <div
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 w-[3px] ${railClass}`}
                />

                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.07] pb-3.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold tabular-nums text-[#F4F4F5]">
                        {g.grievance_id}
                      </span>
                      <span className="rounded border border-white/10 bg-[#171B26] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-sky-300">
                        {g.original_language}
                      </span>
                      <StatusBadge status={g.status} />
                      <span className="rounded border border-white/15 bg-[#0B0E14] px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-zinc-200">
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
                            ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
                            : "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {g.sla_breach_risk ? "SLA BREACH RISK" : "SLA ON TRACK"} ·{" "}
                        {g.sla_days}d demo
                      </span>
                    </div>

                    <div className="mt-2 text-xs font-semibold text-zinc-200">
                      <span className="font-mono text-sky-300">{g.category_id}</span> ·{" "}
                      {g.category} — {g.subcategory}{" "}
                      <span className="font-normal text-zinc-400">
                        · {g.broad_location_locality}, {g.broad_location_taluka}
                      </span>
                      {g.incident_id && (
                        <span className="ml-2 font-mono text-[11px] font-semibold text-zinc-400">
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
                    <div className="rounded-xl border border-white/[0.07] bg-[#0B0E14] p-3.5 text-xs text-zinc-300">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                          AI Recommendation · Not Verified Fact
                        </span>
                        <span className="font-mono text-[10px] font-semibold uppercase text-zinc-400">
                          Sentiment: <span className="text-zinc-200">{g.sentiment}</span>
                        </span>
                      </div>
                      <p className="leading-relaxed text-zinc-100">
                        {g.ai_summary}
                      </p>
                      <p className="mt-2.5 border-t border-white/[0.06] pt-2.5 text-zinc-400">
                        <b className="text-zinc-200">Complaint:</b>{" "}
                        {g.complaint_text}
                      </p>
                      {g.resolution_text && (
                        <p className="mt-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-emerald-200">
                          <b>Resolution:</b> {g.resolution_text}
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-white/[0.08] bg-[#171B26] p-3.5 text-xs">
                      <div className="flex items-center justify-between font-semibold text-[#F4F4F5]">
                        <span className="flex items-center gap-1.5">
                          <ShieldCheck className="h-4 w-4 text-emerald-400" />
                          Policy Gate Reason
                        </span>
                        <span className="font-mono text-xs font-bold tabular-nums text-emerald-300">
                          {(conf * 100).toFixed(0)}% conf
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className={`h-full transition-all ${
                            conf >= 0.85 ? "bg-emerald-400" : "bg-amber-400"
                          }`}
                          style={{ width: `${Math.round(conf * 100)}%` }}
                        />
                      </div>
                      <p className="mt-2 leading-relaxed text-zinc-300">
                        {g.policy_gate_reason}
                      </p>
                    </div>

                    {(g.retrieved_case_ids || []).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider">
                          RAG Precedents:
                        </span>
                        {g.retrieved_case_ids.map((cid) => (
                          <button
                            key={cid}
                            type="button"
                            onClick={() => onOpenTrace(g.grievance_id)}
                            title="Inspect trace with retrieved precedent ID"
                            className="rounded-md border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] tabular-nums text-sky-300 transition hover:border-sky-400/50 hover:bg-sky-500/20"
                          >
                            {cid}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Right: Officer Controls & Routing Panel */}
                  <div className="flex flex-col justify-between space-y-3.5 rounded-xl border border-white/[0.08] bg-[#171B26] p-4 text-xs lg:col-span-5">
                    <div className="space-y-2.5">
                      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-zinc-400">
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
                        className="w-full rounded-lg border border-white/10 bg-[#0B0E14] px-2.5 py-2 text-xs text-[#F4F4F5] focus:border-emerald-500/60 focus:outline-none"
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
                          className="flex-1 rounded-lg border border-white/10 bg-[#0B0E14] px-2.5 py-2 text-xs text-[#F4F4F5] focus:border-emerald-500/60 focus:outline-none"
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

                    <div className="flex flex-wrap gap-2 border-t border-white/[0.08] pt-3">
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
              </motion.article>
            );
          })}
        </div>
      )}
    </div>
  );
}
