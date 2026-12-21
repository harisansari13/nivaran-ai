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
import AuthCard from "./AuthCard";
import {
  EASE_SMOOTH,
  SPRING_SNAPPY,
  STAGGER_CONTAINER,
  STAGGER_ITEM,
} from "../lib/motion";
import {
  DisplacementButton,
  PageHeaderBanner,
  StatusBadge,
} from "./ui/Primitives";

const cardClass =
  "rounded-2xl border border-[#CBD8D2] bg-white shadow-[0_2px_8px_rgba(15,23,42,0.05),0_10px_24px_-12px_rgba(4,120,87,0.08)]";

export default function OfficerDashboard({
  authUser,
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
      iconClass: "bg-slate-100 text-slate-800",
      valColor: "text-slate-900",
      topBar: "bg-slate-800",
    },
    {
      label: "Auto Resolved",
      val: kpis.auto_resolved_count ?? 0,
      icon: CheckCircle2,
      iconClass: "bg-emerald-100 text-emerald-800",
      valColor: "text-emerald-800",
      topBar: "bg-emerald-600",
    },
    {
      label: "Sensitive",
      val: kpis.sensitive_cases ?? 0,
      icon: Lock,
      iconClass: "bg-rose-100 text-rose-800",
      valColor: "text-rose-700",
      topBar: "bg-rose-600",
    },
    {
      label: "SLA Risk",
      val: kpis.sla_alerts_count ?? 0,
      icon: AlertTriangle,
      iconClass: "bg-amber-100 text-amber-800",
      valColor: "text-amber-800",
      topBar: "bg-amber-500",
    },
    {
      label: "Clusters",
      val: kpis.incident_clusters_count ?? 0,
      icon: GitMerge,
      iconClass: "bg-teal-100 text-teal-800",
      valColor: "text-teal-900",
      topBar: "bg-teal-600",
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
              className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 transition-colors duration-150 hover:bg-[#F4F7F6]"
            >
              <X className="h-3.5 w-3.5" /> Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <PageHeaderBanner
        icon={ClipboardList}
        titleLead="Officer Review"
        titleAccent="Queue"
        rightSlot={
          authUser ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-full border border-emerald-200 bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                {authUser.name} ·{" "}
                <span className="font-mono text-emerald-700">{authUser.role}</span>
              </span>
              <DisplacementButton type="button" variant="secondary" onClick={onRefresh}>
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </DisplacementButton>
              <DisplacementButton type="button" variant="secondary" onClick={onSignOut}>
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </DisplacementButton>
            </div>
          ) : null
        }
      />

      {!authUser ? (
        <div className="py-4">
          <AuthCard
            title="Officer Queue Sign-In"
            subtitle="Sign in with Officer or Admin credentials to review grievances, confirm incident clusters, and dispatch department work-orders."
            onAuthenticated={onAuthenticated}
          />
        </div>
      ) : (
        <>

      {/* KPI Bento Row (Mount-Only Stagger + Hover Lift) */}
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
                <span className="text-xs font-semibold text-slate-600">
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
              <div className="border-b border-[#CBD8D2]/70 pb-3.5">
                <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-normal text-slate-900">
                  <AlertOctagon className="h-4 w-4 text-amber-600" />
                  SLA Breach Alerts ({slaAlerts.length})
                </h3>
              </div>
              <div className="mt-3.5 space-y-2.5">
                {slaAlerts.slice(0, 4).map((a) => (
                  <div
                    key={a.grievance_id}
                    className="rounded-xl border border-[#CBD8D2] bg-[#F4F7F6] p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span className="font-mono tabular-nums text-slate-900">
                        {a.grievance_id} · {a.taluka}
                      </span>
                      <span className="rounded-md border border-rose-300 bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                        SLA Risk
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-slate-700">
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
              <div className="border-b border-[#CBD8D2]/70 pb-3.5">
                <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-normal text-slate-900">
                  <GitMerge className="h-4 w-4 text-emerald-700" />
                  Incident Clusters
                </h3>
              </div>
              <div className="mt-3.5 space-y-2.5">
                {multiClusters.slice(0, 4).map((cl) => (
                  <div
                    key={cl.incident_id}
                    className="rounded-xl border border-[#CBD8D2] bg-[#F4F7F6] p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold tabular-nums text-slate-900">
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
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                          Confirmed
                        </span>
                      )}
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {(cl.linked_grievances || []).map((m) => (
                        <span
                          key={m.grievance_id}
                          className="rounded-md border border-[#CBD5E1] bg-white px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-slate-800"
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#CBD8D2] bg-white px-4 py-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterOptions.map(([key, label]) => {
            const active = filterPolicy === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilterPolicy(key)}
                className={`relative z-10 rounded-lg px-3 py-1.5 text-xs font-semibold tracking-normal transition-colors duration-150 ${
                  active ? "text-white" : "text-slate-700 hover:bg-[#F4F7F6] hover:text-slate-950"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="queue-filter-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 -z-10 rounded-lg bg-emerald-700 shadow-2xs"
                  />
                )}
                {label}
              </button>
            );
          })}
        </div>
        <span className="ml-auto font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
          Showing {filtered.length} of {grievances.length}
        </span>
      </div>

      {/* Grievance Review Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-12 text-center text-sm text-slate-600">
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
            const confRatio = Math.max(0.02, Math.min(1, conf));
            const isResolved =
              g.status === "RESOLVED" || g.status === "AUTO_RESOLVED";
            const railClass =
              g.sensitive || g.status === "DISPUTED_REOPENED"
                ? "bg-rose-600"
                : g.sla_breach_risk
                ? "bg-amber-500"
                : isResolved
                ? "bg-emerald-600"
                : "bg-teal-700";

            return (
              <article
                key={g.grievance_id}
                className={`relative overflow-hidden p-5 pl-6 ${cardClass}`}
              >
                {/* 4px Left Status Accent Bar */}
                <div
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 w-1 ${railClass}`}
                />

                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#CBD8D2]/70 pb-3.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                        {g.grievance_id}
                      </span>
                      <StatusBadge status={g.status} />
                      <span className="rounded-md border border-[#CBD5E1] bg-[#F4F7F6] px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-slate-800">
                        P {g.priority_score}
                      </span>
                      {g.sensitive && (
                        <StatusBadge status="SENSITIVE" icon={ShieldAlert} />
                      )}
                      {g.identity_hiding && (
                        <StatusBadge status="IDENTITY HIDDEN" icon={Lock} />
                      )}
                    </div>

                    <div className="mt-2 text-xs text-slate-600">
                      <span className="font-semibold text-slate-900">
                        {g.category} — {g.subcategory}
                      </span>{" "}
                      · {g.broad_location_locality}, {g.broad_location_taluka} ·{" "}
                      <span
                        className={
                          g.sla_breach_risk
                            ? "font-semibold text-amber-800"
                            : "font-medium text-emerald-800"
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#F4F7F6] px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors duration-150 hover:border-emerald-500 hover:bg-white"
                  >
                    <Activity className="h-3.5 w-3.5 text-emerald-700" />
                    Inspect Trace
                  </motion.button>
                </div>

                <div className="mt-4 grid gap-5 lg:grid-cols-12">
                  {/* Left: AI Evidence & Policy Gate */}
                  <div className="space-y-3 lg:col-span-7">
                    <div className="rounded-xl border border-[#CBD8D2] bg-[#F4F7F6] p-3.5 text-xs text-slate-700">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>AI-generated summary — verify before final action</span>
                        <span>
                          Sentiment:{" "}
                          <span className="font-semibold text-slate-900">
                            {g.sentiment}
                          </span>
                        </span>
                      </div>
                      <p className="leading-relaxed text-slate-900">
                        {g.ai_summary}
                      </p>
                      <p className="mt-2.5 border-t border-[#CBD8D2] pt-2.5 text-slate-700">
                        <b className="text-slate-900">Complaint:</b>{" "}
                        {g.complaint_text}
                      </p>
                      {g.resolution_text && (
                        <p className="mt-2.5 rounded-lg border border-emerald-300 bg-emerald-50 p-2.5 text-emerald-950">
                          <b>Resolution:</b> {g.resolution_text}
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-[#CBD8D2] bg-white p-3.5 text-xs">
                      <div className="flex items-center justify-between font-semibold text-slate-900">
                        <span className="flex items-center gap-1.5">
                          <ShieldCheck className="h-4 w-4 text-emerald-700" />
                          Policy Gate Reason
                        </span>
                        <span className="font-mono text-xs font-bold tabular-nums text-emerald-800">
                          {(conf * 100).toFixed(0)}% conf
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E3ECE8]">
                        <motion.div
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: confRatio }}
                          transition={{ duration: 0.45, ease: EASE_SMOOTH }}
                          className={`h-full w-full origin-left rounded-full ${
                            conf >= 0.85 ? "bg-emerald-600" : "bg-amber-500"
                          }`}
                        />
                      </div>
                      <p className="mt-2 leading-relaxed text-slate-600">
                        {g.policy_gate_reason}
                      </p>
                    </div>

                    {(g.retrieved_case_ids || []).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                        <span className="font-semibold">RAG Precedents:</span>
                        {g.retrieved_case_ids.map((cid) => (
                          <button
                            key={cid}
                            type="button"
                            onClick={() => onOpenTrace(g.grievance_id)}
                            title="Inspect trace with retrieved precedent ID"
                            className="rounded-md border border-[#CBD5E1] bg-[#F4F7F6] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-slate-800 transition-colors duration-150 hover:border-emerald-500 hover:bg-white"
                          >
                            {cid}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Right: Officer Controls & Routing */}
                  <div className="flex flex-col justify-between space-y-3.5 rounded-xl border border-[#CBD8D2] bg-[#F4F7F6] p-4 text-xs lg:col-span-5">
                    <div className="space-y-2.5">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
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
                        className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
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
                          className="flex-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                        />
                        <DisplacementButton
                          type="button"
                          variant="slate"
                          onClick={() => handleAssign(g)}
                        >
                          <UserCheck className="h-3.5 w-3.5" /> Assign
                        </DisplacementButton>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 border-t border-[#CBD8D2] pt-3">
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
                        variant="primary"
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
