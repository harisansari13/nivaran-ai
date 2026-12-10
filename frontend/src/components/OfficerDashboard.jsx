import React, { useState } from "react";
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
      showBanner(
        "success",
        `Updated ${grievanceId} — Status: ${updatedStatus}.`
      );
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

  return (
    <div className="space-y-6">
      {actionBanner && (
        <div
          role="alert"
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold shadow-sm ${
            actionBanner.type === "blocked"
              ? "border-rose-300 bg-rose-50 text-rose-900"
              : "border-emerald-300 bg-emerald-50 text-emerald-900"
          }`}
        >
          <div className="flex items-center gap-2">
            {actionBanner.type === "blocked" ? (
              <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            )}
            <span>{actionBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            aria-label="Dismiss alert"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold opacity-80 hover:bg-black/5 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" /> Dismiss
          </button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        {[
          { label: "Live Grievances", val: kpis.total_live_grievances ?? 0, tone: "text-slate-900" },
          { label: "Human Review Queue", val: kpis.human_review_queue ?? 0, tone: "text-indigo-700" },
          { label: "Auto Resolved", val: kpis.auto_resolved_count ?? 0, tone: "text-emerald-700" },
          { label: "Sensitive Protected", val: kpis.sensitive_cases ?? 0, tone: "text-rose-700" },
          { label: "SLA Breach Risk", val: kpis.sla_alerts_count ?? 0, tone: "text-amber-700" },
          { label: "Incident Clusters", val: kpis.incident_clusters_count ?? 0, tone: "text-purple-700" },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {kpi.label}
            </div>
            <div className={`mt-1 text-2xl font-extrabold ${kpi.tone}`}>{kpi.val}</div>
          </div>
        ))}
      </div>

      {(slaAlerts.length > 0 || multiClusters.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {slaAlerts.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
              <h3 className="flex items-center gap-2 text-sm font-bold text-amber-900">
                <AlertOctagon className="h-4 w-4 text-amber-600" />
                Predictive SLA & Escalation Alerts ({slaAlerts.length})
              </h3>
              <div className="mt-2.5 space-y-2">
                {slaAlerts.slice(0, 4).map((a) => (
                  <div
                    key={a.grievance_id}
                    className="rounded-lg border border-amber-200 bg-white p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span className="font-mono text-slate-900">
                        {a.grievance_id} · {a.taluka}
                      </span>
                      <span className="rounded bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                        SLA BREACH RISK
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600">{a.sla_alert_reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {multiClusters.length > 0 && (
            <div className="rounded-2xl border border-purple-200 bg-purple-50/70 p-4">
              <h3 className="flex items-center gap-2 text-sm font-bold text-purple-900">
                <GitMerge className="h-4 w-4 text-purple-600" />
                Geo-Temporal Incident Clusters (Zero Silent Drops)
              </h3>
              <div className="mt-2.5 space-y-2">
                {multiClusters.slice(0, 4).map((cl) => (
                  <div
                    key={cl.incident_id}
                    className="rounded-lg border border-purple-200 bg-white p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-purple-900">
                        {cl.incident_id} · {cl.broad_location_taluka} ({cl.ticket_count} ticket(s))
                      </span>
                      {cl.status !== "CONFIRMED" ? (
                        <button
                          onClick={() => handleConfirmIncident(cl.incident_id)}
                          className="rounded bg-purple-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-purple-700"
                        >
                          Confirm Cluster
                        </button>
                      ) : (
                        <span className="text-[10px] font-bold text-emerald-700">
                          ✓ CONFIRMED
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {(cl.linked_grievances || []).map((m) => (
                        <span
                          key={m.grievance_id}
                          className="rounded bg-purple-50 px-2 py-0.5 font-mono text-[11px] text-purple-900"
                        >
                          {m.grievance_id}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap gap-2">
          {[
            ["ALL", "All Grievances"],
            ["HUMAN_REVIEW", "Human Review / Disputed"],
            ["SENSITIVE", "Sensitive / Identity Hidden"],
            ["SLA_ALERT", "SLA Breach Risk"],
            ["AUTO_RESOLVED", "Auto Resolved"],
          ].map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFilterPolicy(key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filterPolicy === key
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh Queue
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No grievances in this filter yet. Submit one from the Citizen Portal.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((g) => {
            const draft = assignDrafts[g.grievance_id] || {
              department_id: g.department_id,
              assigned_officer: g.assigned_officer,
            };
            const conf = Number(g.ai_confidence || 0);
            return (
              <div
                key={g.grievance_id}
                className={`rounded-2xl border bg-white p-5 shadow-sm ${
                  g.sensitive ? "border-rose-300" : "border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-extrabold text-slate-900">
                        {g.grievance_id}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold uppercase text-slate-700">
                        {g.original_language}
                      </span>
                      <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-bold text-indigo-800">
                        {g.status}
                      </span>
                      <span className="rounded-full bg-slate-900 px-2.5 py-0.5 font-mono text-xs font-bold text-white">
                        P: {g.priority_score}
                      </span>
                      {g.sensitive && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-800">
                          <ShieldAlert className="h-3.5 w-3.5" /> SENSITIVE
                        </span>
                      )}
                      {g.identity_hiding && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-bold text-white">
                          <Lock className="h-3 w-3" /> IDENTITY HIDDEN
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          g.sla_breach_risk
                            ? "bg-amber-100 text-amber-900"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {g.sla_breach_risk ? "SLA BREACH RISK" : "SLA ON TRACK"} ({g.sla_days}d demo)
                      </span>
                    </div>
                    <div className="mt-1.5 text-xs font-semibold text-slate-700">
                      {g.category_id} · {g.category} — {g.subcategory} |{" "}
                      <span className="text-slate-500">
                        {g.broad_location_locality}, {g.broad_location_taluka}
                      </span>
                      {g.incident_id && (
                        <span className="ml-2 font-mono text-purple-700">
                          · {g.incident_id}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => onOpenTrace(g.grievance_id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Activity className="h-3.5 w-3.5" /> Inspect Trace
                  </button>
                </div>

                <div className="mt-3 grid gap-4 lg:grid-cols-12">
                  <div className="space-y-2 lg:col-span-7">
                    <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                      <div className="mb-1 flex items-center justify-between text-[11px] font-bold uppercase text-indigo-700">
                        <span>AI Summary (Recommendation — Not Verified Fact)</span>
                        <span>Sentiment: {g.sentiment}</span>
                      </div>
                      <p>{g.ai_summary}</p>
                      <p className="mt-1.5 text-slate-500">
                        <b>Complaint:</b> {g.complaint_text}
                      </p>
                      {g.resolution_text && (
                        <p className="mt-1.5 text-emerald-800">
                          <b>Resolution:</b> {g.resolution_text}
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-slate-200 p-3 text-xs">
                      <div className="flex items-center justify-between font-semibold text-slate-800">
                        <span className="flex items-center gap-1.5">
                          <ShieldCheck className="h-4 w-4 text-indigo-600" />
                          Policy Gate Reason
                        </span>
                        <span className="font-mono text-indigo-700">
                          Confidence: {(conf * 100).toFixed(0)}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full ${
                            conf >= 0.85 ? "bg-emerald-500" : "bg-amber-500"
                          }`}
                          style={{ width: `${Math.round(conf * 100)}%` }}
                        />
                      </div>
                      <p className="mt-2 text-slate-600">{g.policy_gate_reason}</p>
                    </div>

                    {(g.retrieved_case_ids || []).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="font-semibold">RAG Precedents:</span>
                        {g.retrieved_case_ids.map((cid) => (
                          <span
                            key={cid}
                            className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-700"
                          >
                            {cid}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs lg:col-span-5">
                    <div className="font-bold text-slate-800">Officer Controls & Routing</div>
                    <div className="grid gap-2">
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
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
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
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                        <button
                          onClick={() => handleAssign(g)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
                        >
                          <UserCheck className="h-3.5 w-3.5" /> Assign
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        onClick={() => handleCreateWorkOrder(g.grievance_id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800 hover:bg-slate-100"
                      >
                        <Wrench className="h-3.5 w-3.5" /> Mock Work-Order
                      </button>
                      <button
                        onClick={() => handleStatusChange(g.grievance_id, "IN_PROGRESS")}
                        className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-800 hover:bg-indigo-100"
                      >
                        Mark In-Progress
                      </button>
                      <button
                        onClick={() => handleStatusChange(g.grievance_id, "RESOLVED", false)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Officer Resolve
                      </button>
                      {g.sensitive && (
                        <button
                          onClick={() => handleStatusChange(g.grievance_id, "AUTO_RESOLVED", true)}
                          className="rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-800 hover:bg-rose-100"
                        >
                          Test AI Auto-Close Block
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
