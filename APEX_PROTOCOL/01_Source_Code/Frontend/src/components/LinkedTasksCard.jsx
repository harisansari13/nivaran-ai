import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  GitBranch,
  Lock,
  PlayCircle,
  ShieldAlert,
} from "lucide-react";
import { api } from "../api";

const STATUS_META = {
  READY: {
    label: "READY (Can Start)",
    cls: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
  },
  BLOCKED: {
    label: "BLOCKED",
    cls: "border-amber-500/35 bg-amber-500/15 text-amber-300",
  },
  IN_PROGRESS: {
    label: "IN PROGRESS",
    cls: "border-white/12 bg-[#111226] text-white",
  },
  COMPLETED: {
    label: "COMPLETED",
    cls: "border-emerald-500/50 bg-emerald-600 text-white",
  },
  LOOP_ESCALATED: {
    label: "LOOP STOPPED → Senior Officer",
    cls: "border-rose-500/35 bg-rose-500/15 text-rose-300",
  },
};

export default function LinkedTasksCard({ grievanceId, sourceText = "", canEdit = false, refreshSignal = 0 }) {
  const [tasks, setTasks] = useState([]);
  const [timelineData, setTimelineData] = useState(null);
  const [busyId, setBusyId] = useState("");
  const [msg, setMsg] = useState({ type: "", text: "" });
  const [transferTarget, setTransferTarget] = useState({});

  const loadAll = useCallback(async () => {
    if (!grievanceId) return;
    try {
      const [tRes, tlRes] = await Promise.all([
        api.listGrievanceTasks(grievanceId),
        api.getGrievanceTimeline(grievanceId),
      ]);
      setTasks(tRes.tasks || []);
      setTimelineData(tlRes);
    } catch {
      // Non-blocking secondary panel
    }
  }, [grievanceId]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshSignal]);

  const handleDecomposeDemo = async () => {
    setBusyId("decompose");
    setMsg({ type: "", text: "" });
    try {
      const text =
        sourceText || "burst water pipe damaged road and streetlight in Wazirabad Nanded";
      const res = await api.createOrDecomposeTasks(grievanceId, {
        auto_decompose: true,
        text,
      });
      setTasks(res.tasks || []);
      setMsg({
        type: "ok",
        text: res.auto_decomposed
          ? "Created linked multi-department tasks under this grievance ID."
          : "Linked tasks already exist for this grievance.",
      });
    } catch (err) {
      setMsg({ type: "err", text: err.message || "Could not create tasks." });
    } finally {
      setBusyId("");
    }
  };

  const handleStatus = async (taskId, nextStatus) => {
    setBusyId(taskId);
    setMsg({ type: "", text: "" });
    try {
      await api.updateTask(taskId, { status: nextStatus });
      setMsg({ type: "ok", text: `Task ${taskId} updated to ${nextStatus}.` });
      await loadAll();
    } catch (err) {
      setMsg({ type: "err", text: err.message || "Dependency conflict." });
    } finally {
      setBusyId("");
    }
  };

  const handleTransfer = async (task) => {
    const dest = transferTarget[task.task_id] || (task.department_id === "DEPT_WATER" ? "DEPT_ROADS" : "DEPT_WATER");
    setBusyId(task.task_id);
    setMsg({ type: "", text: "" });
    try {
      const res = await api.transferTask(task.task_id, {
        to_dept: dest,
        reason: "Inter-department hand-off",
      });
      setMsg({
        type: res.loop_detected ? "err" : "ok",
        text: res.loop_detected
          ? `Loop stopped! ${task.task_id} escalated to Senior Officer.`
          : `Transferred ${task.task_id} to ${dest}.`,
      });
      await loadAll();
    } catch (err) {
      setMsg({ type: "err", text: err.message || "Transfer blocked." });
    } finally {
      setBusyId("");
    }
  };

  const incompleteCount = tasks.filter((t) => t.status !== "COMPLETED").length;

  return (
    <div className="space-y-4">
      {/* Multi-Department Linked Tasks DAG */}
      <div className="rounded-xl border border-white/[0.08] bg-[#0E0F21] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-emerald-300" />
            <h4 className="font-display text-sm font-semibold text-white">
              Linked Tasks &amp; Dependencies
            </h4>
            {tasks.length > 0 && incompleteCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                <Lock className="h-3 w-3" />
                Parent Close Locked ({incompleteCount} open)
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={busyId === "decompose"}
            onClick={handleDecomposeDemo}
            className="rounded-lg border border-white/[0.08] bg-[#111226] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:border-emerald-500/50 hover:bg-[#1B1E3B] disabled:opacity-50"
          >
            {tasks.length === 0 ? "Decompose Multi-Dept Demo" : "Refresh Tasks"}
          </button>
        </div>

        {msg.text && (
          <div
            className={`mt-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
              msg.type === "err"
                ? "border-rose-500/30 bg-rose-500/15 text-rose-300"
                : "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
            }`}
          >
            {msg.type === "err" ? (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{msg.text}</span>
          </div>
        )}

        {tasks.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">
            No multi-department subtasks linked yet. Click &quot;Decompose Multi-Dept Demo&quot; to simulate burst pipe + streetlight + road repair dependencies.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {tasks.map((t) => {
              const meta = STATUS_META[t.status] || STATUS_META.READY;
              const blockedBy = (t.depends_on_task_ids || []).join(", ");
              return (
                <div
                  key={t.task_id}
                  className="rounded-lg border border-white/[0.08] bg-white/[0.04] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-white">{t.task_id}</span>
                      <span className="font-semibold text-slate-200">{t.title}</span>
                      <span className="rounded border border-white/[0.08] bg-[#0E0F21] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                        {t.department_id}
                      </span>
                    </div>
                    <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${meta.cls}`}>
                      {meta.label}
                      {t.status === "BLOCKED" && blockedBy ? ` (on ${blockedBy})` : ""}
                    </span>
                  </div>

                  {t.responsible_senior_officer && (
                    <p className="mt-1.5 text-[11px] font-semibold text-rose-300">
                      Escalated Owner: {t.responsible_senior_officer} (Transfers frozen)
                    </p>
                  )}

                  {canEdit && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {t.status !== "COMPLETED" && (
                        <button
                          type="button"
                          disabled={busyId === t.task_id}
                          onClick={() => handleStatus(t.task_id, "COMPLETED")}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Complete
                        </button>
                      )}
                      {t.status === "READY" && (
                        <button
                          type="button"
                          disabled={busyId === t.task_id}
                          onClick={() => handleStatus(t.task_id, "IN_PROGRESS")}
                          className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#0E0F21] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#111226] disabled:opacity-50"
                        >
                          <PlayCircle className="h-3 w-3" /> Start
                        </button>
                      )}
                      <select
                        aria-label={`Transfer destination department for ${t.task_id}`}
                        value={
                          transferTarget[t.task_id] ||
                          (t.department_id === "DEPT_WATER" ? "DEPT_ROADS" : "DEPT_WATER")
                        }
                        onChange={(e) =>
                          setTransferTarget((prev) => ({ ...prev, [t.task_id]: e.target.value }))
                        }
                        className="h-7 rounded-md border border-white/[0.08] bg-[#0E0F21] px-2 font-mono text-[10px] text-slate-200"
                      >
                        <option value="DEPT_WATER">DEPT_WATER</option>
                        <option value="DEPT_ROADS">DEPT_ROADS</option>
                        <option value="DEPT_ELEC">DEPT_ELEC</option>
                      </select>
                      <button
                        type="button"
                        disabled={busyId === t.task_id}
                        onClick={() => handleTransfer(t)}
                        className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#0E0F21] px-2.5 py-1 text-[11px] font-semibold text-white hover:border-purple-400/50 disabled:opacity-50"
                      >
                        <ArrowRightLeft className="h-3 w-3" /> Transfer
                      </button>
                    </div>
                  )}

                  {(t.transfer_history || []).length > 0 && (
                    <div className="mt-2 border-t border-white/[0.08] pt-2 text-[11px] text-slate-400">
                      <span className="font-semibold text-slate-200">Transfer History: </span>
                      {t.transfer_history
                        .map(
                          (h) =>
                            `${h.from_dept} → ${h.to_dept} (v${h.progress_version}${h.loop_detected ? ", LOOP STOPPED" : ""})`
                        )
                        .join(" · ")}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Unified Extension 07 Case Timeline */}
      {timelineData && (timelineData.timeline || []).length > 0 && (
        <div className="rounded-xl border border-white/[0.08] bg-[#0E0F21] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-2.5">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-white" />
              <h4 className="font-display text-sm font-semibold text-white">
                Escalation Timeline
              </h4>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="rounded border border-white/[0.08] bg-[#111226] px-2 py-0.5 font-mono font-semibold text-white">
                L{timelineData.escalation_level} · {timelineData.current_owner_role}
              </span>
              {timelineData.human_intervention_required && (
                <span className="inline-flex items-center gap-1 rounded border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 font-semibold text-rose-300">
                  <AlertTriangle className="h-3 w-3" />
                  HUMAN_INTERVENTION_REQUIRED
                </span>
              )}
            </div>
          </div>
          <ol className="mt-3 space-y-2">
            {timelineData.timeline.map((evt) => (
              <li
                key={evt.event_id}
                className="rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-white">{evt.type}</span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {new Date(evt.timestamp).toLocaleString()}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-200">{evt.reason}</p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
