import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  GitMerge,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Wrench,
  X,
} from "lucide-react";
import { api } from "../api";
import {
  EASE_SMOOTH,
  SPRING_SNAPPY,
  STAGGER_CONTAINER,
  STAGGER_ITEM,
} from "../lib/motion";
import AuthCard from "./AuthCard";
import {
  DisplacementButton,
  DynamicIslandStatus,
  PageHeaderBanner,
  StatusBadge,
} from "./ui/Primitives";

const cardClass =
  "rounded-2xl border border-[#36415A]/20 bg-white shadow-[0_1px_2px_rgba(54,65,90,0.04),0_12px_28px_-14px_rgba(54,65,90,0.12)]";

export default function OfficerDashboard({
  authUser,
  health,
  activeReviewCount,
  onAuthenticated,
  onSignOut,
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
    setActionBanner({ id: Date.now(), type, text });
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
      icon: ClipboardList,
      iconClass: "bg-[#9ED3DC]/40 text-[#36415A]",
      valColor: "text-[#36415A]",
      topBar: "bg-[#36415A]",
    },
    {
      label: "Auto Resolved",
      val: kpis.auto_resolved_count ?? 0,
      icon: CheckCircle2,
      iconClass: "bg-emerald-50 text-[#2A835F]",
      valColor: "text-[#2A835F]",
      topBar: "bg-[#2A835F]",
    },
    {
      label: "Sensitive",
      val: kpis.sensitive_cases ?? 0,
      icon: Lock,
      iconClass: "bg-rose-50 text-[#BE123C]",
      valColor: "text-[#BE123C]",
      topBar: "bg-[#BE123C]",
    },
    {
      label: "SLA Risk",
      val: kpis.sla_alerts_count ?? 0,
      icon: AlertTriangle,
      iconClass: "bg-amber-50 text-[#B45309]",
      valColor: "text-[#B45309]",
      topBar: "bg-[#B45309]",
    },
    {
      label: "Clusters",
      val: kpis.incident_clusters_count ?? 0,
      icon: GitMerge,
      iconClass: "bg-[#9ED3DC]/40 text-[#36415A]",
      valColor: "text-[#36415A]",
      topBar: "bg-[#9ED3DC]",
    },
  ];

  const filterOptions = [
    ["ALL", "All Grievances"],
    ["HUMAN_REVIEW", "Human Review / Disputed"],
    ["SENSITIVE", "Sensitive / Identity Hidden"],
    ["SLA_ALERT", "SLA Breach Risk"],
    ["AUTO_RESOLVED", "Auto Resolved"],
  ];

  return (
    <div className="space-y-6">
      {/* Dismissible Action Banner with 403 Guardrail Micro-Shake */}
      <AnimatePresence>
        {actionBanner && (
          <motion.div
            key={actionBanner.id}
            initial={{ opacity: 0, y: -12 }}
            animate={
              actionBanner.type === "blocked"
                ? {
                    opacity: 1,
                    y: 0,
                    x: [0, -6, 6, -4, 4, 0],
                  }
                : { opacity: 1, y: 0 }
            }
            exit={{ opacity: 0, y: -8 }}
            transition={
              actionBanner.type === "blocked"
                ? {
                    opacity: { duration: 0.18, ease: EASE_SMOOTH },
                    y: { duration: 0.2, ease: EASE_SMOOTH },
                    x: { duration: 0.35, ease: "easeInOut" },
                  }
                : { duration: 0.2, ease: EASE_SMOOTH }
            }
            role="alert"
            className={`sticky top-20 z-20 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold shadow-md ${
              actionBanner.type === "blocked"
                ? "border-rose-300 bg-rose-50 text-[#BE123C]"
                : "border-[#2A835F]/40 bg-[#ECFDF5] text-[#2A835F]"
            }`}
          >
            <div className="flex items-center gap-2.5">
              {actionBanner.type === "blocked" ? (
                <ShieldAlert className="h-4.5 w-4.5 shrink-0" />
              ) : (
                <CheckCircle2 className="h-4.5 w-4.5 shrink-0" />
              )}
              <span>{actionBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              aria-label="Dismiss alert"
              className="inline-flex items-center gap-1 rounded-md border border-[#36415A]/25 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#36415A] transition-colors duration-150 hover:bg-[#9ED3DC]/25"
            >
              <X className="h-3.5 w-3.5" /> Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <PageHeaderBanner
        icon={ClipboardList}
        titleLead="Officer"
        titleAccent="Panel"
        rightSlot={
          <div className="flex flex-wrap items-center gap-2.5">
            <DynamicIslandStatus
              health={health}
              activeReviewCount={activeReviewCount}
            />
            {authUser && (
              <>
                <span className="rounded-full border border-[#36415A]/20 bg-white px-3 py-1.5 text-xs font-semibold text-[#36415A] shadow-[0_1px_2px_rgba(54,65,90,0.04)]">
                  {authUser.name} ·{" "}
                  <span className="font-mono text-[#2A835F]">{authUser.role}</span>
                </span>
                <DisplacementButton type="button" variant="secondary" onClick={onRefresh}>
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </DisplacementButton>
                <DisplacementButton type="button" variant="secondary" onClick={onSignOut}>
                  <LogOut className="h-3.5 w-3.5" /> Sign Out
                </DisplacementButton>
              </>
            )}
          </div>
        }
      />

      {!authUser ? (
        <div className="py-4">
          <AuthCard
            title="Officer Panel Sign-In"
            subtitle="Sign in with Officer or Admin credentials to review grievances, confirm incident clusters, and dispatch department work-orders."
            onAuthenticated={onAuthenticated}
          />
        </div>
      ) : (
        <>
          {/* KPI Bento Row */}
          <motion.div
            variants={STAGGER_CONTAINER}
            initial="hidden"
            animate="visible"
            className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-5"
          >
            {kpiCards.map((tile) => {
              const Icon = tile.icon;
              return (
                <motion.div
                  key={tile.label}
                  variants={STAGGER_ITEM}
                  whileHover={{ y: -2 }}
                  transition={{ duration: 0.16, ease: EASE_SMOOTH }}
                  className={`relative flex flex-col justify-between overflow-hidden p-5 pt-6 ${cardClass}`}
                >
                  <div
                    aria-hidden="true"
                    className={`absolute inset-x-0 top-0 h-1 ${tile.topBar}`}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#36415A]/75">
                      {tile.label}
                    </span>
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${tile.iconClass}`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <div
                    className={`mt-3 font-mono text-3xl font-extrabold tracking-normal tabular-nums ${tile.valColor}`}
                  >
                    {tile.val}
                  </div>
                </motion.div>
              );
            })}
          </motion.div>

          {/* SLA Breach Alerts & Incident Clusters */}
          {(slaAlerts.length > 0 || multiClusters.length > 0) && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {slaAlerts.length > 0 && (
                <section className={`p-5 ${cardClass}`}>
                  <div className="border-b border-[#36415A]/15 pb-3.5">
                    <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-normal text-[#36415A]">
                      <AlertOctagon className="h-4 w-4 text-[#B45309]" />
                      SLA Breach Alerts ({slaAlerts.length})
                    </h3>
                  </div>
                  <div className="mt-3.5 space-y-2.5">
                    {slaAlerts.slice(0, 4).map((a) => (
                      <div
                        key={a.grievance_id}
                        className="rounded-xl border border-[#36415A]/15 bg-[#F7FAFB] p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span className="font-mono tabular-nums text-[#36415A]">
                            {a.grievance_id} · {a.taluka}
                          </span>
                          <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-[#B45309]">
                            SLA Risk
                          </span>
                        </div>
                        <p className="mt-1.5 leading-relaxed text-[#36415A]/80">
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
                  <div className="border-b border-[#36415A]/15 pb-3.5">
                    <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-normal text-[#36415A]">
                      <GitMerge className="h-4 w-4 text-[#2A835F]" />
                      Incident Clusters
                    </h3>
                  </div>
                  <div className="mt-3.5 space-y-2.5">
                    {multiClusters.slice(0, 4).map((cl) => (
                      <div
                        key={cl.incident_id}
                        className="rounded-xl border border-[#36415A]/15 bg-[#F7FAFB] p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-bold tabular-nums text-[#36415A]">
                            {cl.incident_id} · {cl.broad_location_taluka} ({cl.ticket_count}{" "}
                            ticket{cl.ticket_count === 1 ? "" : "s"})
                          </span>
                          {cl.status !== "CONFIRMED" ? (
                            <DisplacementButton
                              type="button"
                              variant="emerald"
                              className="px-2.5 py-1 text-[11px]"
                              onClick={() => handleConfirmIncident(cl.incident_id)}
                            >
                              Confirm Cluster
                            </DisplacementButton>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#2A835F]/35 bg-[#2A835F]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#2A835F]">
                              Confirmed
                            </span>
                          )}
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {(cl.linked_grievances || []).map((m) => (
                            <span
                              key={m.grievance_id}
                              className="rounded-md border border-[#9ED3DC] bg-[#9ED3DC]/30 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[#36415A]"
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

          {/* Sliding Pill Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#36415A]/20 bg-white px-4 py-2.5 shadow-2xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {filterOptions.map(([key, label]) => {
                const active = filterPolicy === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilterPolicy(key)}
                    className={`relative z-10 rounded-lg px-3 py-1.5 text-xs font-semibold tracking-normal transition-colors duration-150 ${
                      active ? "text-white" : "text-[#36415A]/80 hover:bg-[#9ED3DC]/25 hover:text-[#36415A]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="queue-filter-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 -z-10 rounded-lg bg-[#36415A] shadow-2xs"
                      />
                    )}
                    {label}
                  </button>
                );
              })}
            </div>
            <span className="ml-auto font-mono text-[11px] font-semibold text-[#36415A]/70 tabular-nums">
              Showing {filtered.length} of {grievances.length}
            </span>
          </div>

          {/* Grievance Review Cards */}
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#36415A]/30 bg-white p-12 text-center text-sm text-[#36415A]/75">
              No grievances match this filter yet.
            </div>
          ) : (
            <div className="space-y-4">
              {filtered.map((g) => {
                const draft = assignDrafts[g.grievance_id] || {
                  department_id: g.department_id,
                  assigned_officer: g.assigned_officer,
                };
                const conf = Number(g.ai_confidence || 0);
                const confRatio = Math.max(0.02, Math.min(1, conf));
                const isResolved =
                  g.status === "RESOLVED" || g.status === "AUTO_RESOLVED";
                const railClass =
                  g.sensitive || g.status === "DISPUTED_REOPENED"
                    ? "bg-[#BE123C]"
                    : g.sla_breach_risk
                    ? "bg-[#B45309]"
                    : isResolved
                    ? "bg-[#2A835F]"
                    : "bg-[#36415A]";

                return (
                  <article
                    key={g.grievance_id}
                    className={`relative overflow-hidden p-5 pl-6 ${cardClass}`}
                  >
                    <div
                      aria-hidden="true"
                      className={`absolute inset-y-0 left-0 w-1 ${railClass}`}
                    />

                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#36415A]/15 pb-3.5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold tabular-nums text-[#36415A]">
                            {g.grievance_id}
                          </span>
                          <StatusBadge status={g.status} />
                          <span className="rounded-md border border-[#9ED3DC] bg-[#9ED3DC]/30 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#36415A]">
                            P {g.priority_score}
                          </span>
                          {g.sensitive && (
                            <StatusBadge status="SENSITIVE" icon={ShieldAlert} />
                          )}
                          {g.identity_hiding && (
                            <StatusBadge status="IDENTITY HIDDEN" icon={Lock} />
                          )}
                        </div>

                        <div className="mt-2 text-xs text-[#36415A]/75">
                          <span className="font-semibold text-[#36415A]">
                            {g.category} — {g.subcategory}
                          </span>{" "}
                          · {g.broad_location_locality}, {g.broad_location_taluka} ·{" "}
                          <span
                            className={
                              g.sla_breach_risk
                                ? "font-semibold text-[#B45309]"
                                : "font-semibold text-[#2A835F]"
                            }
                          >
                            {g.sla_breach_risk ? "SLA Risk" : "On Track"} ({g.sla_days}d)
                          </span>
                        </div>
                      </div>

                      <motion.button
                        whileTap={{ scale: 0.985 }}
                        type="button"
                        onClick={() => onOpenTrace(g.grievance_id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#36415A]/20 bg-[#F7FAFB] px-3 py-1.5 text-xs font-semibold text-[#36415A] transition-colors duration-150 hover:border-[#9ED3DC] hover:bg-[#9ED3DC]/30"
                      >
                        <Activity className="h-3.5 w-3.5 text-[#2A835F]" />
                        Inspect Trace
                      </motion.button>
                    </div>

                    <div className="mt-4 grid gap-5 lg:grid-cols-12">
                      {/* Left: AI Evidence & Policy Gate */}
                      <div className="space-y-3 lg:col-span-7">
                        <div className="rounded-xl border border-[#36415A]/15 bg-[#F7FAFB] p-3.5 text-xs text-[#36415A]/85">
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#36415A]/65">
                            <span>AI-generated summary — verify before final action</span>
                            <span>
                              Sentiment:{" "}
                              <span className="font-semibold text-[#36415A]">
                                {g.sentiment}
                              </span>
                            </span>
                          </div>
                          <p className="leading-relaxed text-[#36415A]">
                            {g.ai_summary}
                          </p>
                          <p className="mt-2.5 border-t border-[#36415A]/15 pt-2.5 text-[#36415A]/85">
                            <b className="text-[#36415A]">Complaint:</b>{" "}
                            {g.complaint_text}
                          </p>
                          {g.resolution_text && (
                            <p className="mt-2.5 rounded-lg border border-[#2A835F]/35 bg-[#2A835F]/10 p-2.5 text-[#2A835F]">
                              <b>Resolution:</b> {g.resolution_text}
                            </p>
                          )}
                        </div>

                        <div className="rounded-xl border border-[#36415A]/20 bg-white p-3.5 text-xs">
                          <div className="flex items-center justify-between font-semibold text-[#36415A]">
                            <span className="flex items-center gap-1.5">
                              <ShieldCheck className="h-4 w-4 text-[#2A835F]" />
                              Policy Gate Reason
                            </span>
                            <span className="font-mono text-xs font-bold tabular-nums text-[#36415A]">
                              {(conf * 100).toFixed(0)}% conf
                            </span>
                          </div>
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#36415A]/15">
                            <motion.div
                              initial={{ scaleX: 0 }}
                              animate={{ scaleX: confRatio }}
                              transition={{ duration: 0.45, ease: EASE_SMOOTH }}
                              className={`h-full w-full origin-left rounded-full ${
                                conf >= 0.85 ? "bg-[#2A835F]" : "bg-[#B45309]"
                              }`}
                            />
                          </div>
                          <p className="mt-2 leading-relaxed text-[#36415A]/75">
                            {g.policy_gate_reason}
                          </p>
                        </div>

                        {(g.retrieved_case_ids || []).length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#36415A]/75">
                            <span className="font-semibold">RAG Precedents:</span>
                            {g.retrieved_case_ids.map((cid) => (
                              <button
                                key={cid}
                                type="button"
                                onClick={() => onOpenTrace(g.grievance_id)}
                                title="Inspect trace with retrieved precedent ID"
                                className="rounded-md border border-[#9ED3DC] bg-[#9ED3DC]/25 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[#36415A] transition-colors duration-150 hover:bg-[#9ED3DC]/45"
                              >
                                {cid}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Right: Officer Controls & Routing */}
                      <div className="flex flex-col justify-between space-y-3.5 rounded-xl border border-[#36415A]/15 bg-[#F7FAFB] p-4 text-xs lg:col-span-5">
                        <div className="space-y-2.5">
                          <div className="text-[11px] font-bold uppercase tracking-wide text-[#36415A]/75">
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
                            className="w-full rounded-lg border-[1.5px] border-[#36415A]/45 bg-[#FCFEFE] px-2.5 py-2 text-xs text-[#36415A] hover:border-[#36415A]/70 focus:border-[#2A835F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
                          >
                            {departments.map((d) => (
                              <option key={d.department_id} value={d.department_id}>
                                {d.department_id} · {d.department_name}
                              </option>
                            ))}
                          </select>
                          <div className="flex flex-col gap-2 sm:flex-row">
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
                              className="flex-1 rounded-lg border-[1.5px] border-[#36415A]/45 bg-[#FCFEFE] px-2.5 py-2 text-xs text-[#36415A] hover:border-[#36415A]/70 focus:border-[#2A835F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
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

                        <div className="flex flex-wrap gap-2 border-t border-[#36415A]/15 pt-3">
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
        </>
      )}
    </div>
  );
}
