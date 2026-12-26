import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  GitMerge,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
  Wrench,
  X,
} from "lucide-react";
import { api } from "../api";
import {
  DISCLOSURE_VARIANTS,
  EASE_SNAP,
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

const PENDING_STATUSES = new Set([
  "OPEN",
  "HUMAN_REVIEW",
  "DISPUTED_REOPENED",
  "IN_PROGRESS",
  "QUEUED",
  "RECEIVED",
  "PROCESSING",
  "FAILED_RETRYING",
]);

function formatSlaAge(submissionDate) {
  if (!submissionDate) return "Just now";
  const parsed = new Date(submissionDate);
  if (Number.isNaN(parsed.getTime())) return "Live";
  const diffMs = Math.max(0, Date.now() - parsed.getTime());
  const totalMins = Math.floor(diffMs / 60000);
  if (totalMins < 60) return `${Math.max(1, totalMins)}m ago`;
  const totalHours = Math.floor(totalMins / 60);
  if (totalHours < 72) return `${totalHours}h ago`;
  const days = Math.floor(totalHours / 24);
  return `${days}d (${totalHours}h)`;
}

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
  const [searchQuery, setSearchQuery] = useState("");
  const [actionBanner, setActionBanner] = useState(null);
  const [guardrailAlert, setGuardrailAlert] = useState(null);
  const [assignDrafts, setAssignDrafts] = useState({});
  const [resolveDrafts, setResolveDrafts] = useState({});
  const [draftingReplyId, setDraftingReplyId] = useState("");
  const [checkingClosureId, setCheckingClosureId] = useState("");

  const isDeptScopedOfficer = Boolean(
    authUser && authUser.role !== "ADMIN" && authUser.department_id
  );
  const scopedDepartmentName = useMemo(() => {
    if (!isDeptScopedOfficer || !authUser?.department_id) {
      return "District-Wide (Admin)";
    }
    const found = (departments || []).find(
      (d) => d.department_id === authUser.department_id
    );
    return found ? found.department_name : authUser.department_id;
  }, [isDeptScopedOfficer, authUser?.department_id, departments]);

  const kpis = analytics?.kpis || {};
  const governance = analytics?.governance || null;
  const slaAlerts = analytics?.sla_alerts || [];

  const incidentById = useMemo(() => {
    const map = {};
    (incidents || []).forEach((inc) => {
      if (inc?.incident_id) {
        map[inc.incident_id] = inc;
      }
    });
    return map;
  }, [incidents]);

  const multiClusters = useMemo(
    () =>
      (incidents || []).filter(
        (c) => (c.linked_grievances || []).length > 0 || (c.ticket_count || 0) > 1
      ),
    [incidents]
  );

  const duplicateClusterCount = useMemo(
    () =>
      (incidents || []).filter(
        (c) => (c.ticket_count || 0) > 1 || (c.linked_grievances || []).length > 1
      ).length,
    [incidents]
  );

  const pendingReviewCount = useMemo(() => {
    if ((grievances || []).length > 0) {
      return grievances.filter((g) =>
        PENDING_STATUSES.has((g.status || "").toUpperCase())
      ).length;
    }
    return kpis.human_review_queue ?? 0;
  }, [grievances, kpis.human_review_queue]);

  const slaRiskCount = useMemo(() => {
    if ((grievances || []).length > 0) {
      return grievances.filter((g) => Boolean(g.sla_breach_risk)).length;
    }
    return kpis.sla_alerts_count ?? 0;
  }, [grievances, kpis.sla_alerts_count]);

  const sensitiveCount = useMemo(() => {
    if ((grievances || []).length > 0) {
      return grievances.filter((g) => Boolean(g.sensitive)).length;
    }
    return kpis.sensitive_cases ?? 0;
  }, [grievances, kpis.sensitive_cases]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (grievances || []).filter((g) => {
      const statusUpper = (g.status || "").toUpperCase();
      if (filterPolicy === "PENDING" && !PENDING_STATUSES.has(statusUpper)) {
        return false;
      }
      if (filterPolicy === "SLA_ALERT" && !g.sla_breach_risk) {
        return false;
      }
      if (filterPolicy === "SENSITIVE" && !g.sensitive) {
        return false;
      }
      if (filterPolicy === "ESCALATED" && Number(g.escalation_level || 0) < 1) {
        return false;
      }
      if (filterPolicy === "CLUSTERS") {
        const linkedCount =
          (g.incident_id &&
            (incidentById[g.incident_id]?.ticket_count ||
              incidentById[g.incident_id]?.linked_grievances?.length ||
              0)) ||
          0;
        if (!g.incident_id || linkedCount < 2) {
          return false;
        }
      }
      if (q) {
        const haystack = [
          g.grievance_id,
          g.category,
          g.subcategory,
          g.category_id,
          g.department_id,
          g.department_name,
          g.broad_location_locality,
          g.broad_location_taluka,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [grievances, filterPolicy, searchQuery, incidentById]);

  const showBanner = (type, text) => {
    setActionBanner({ id: Date.now(), type, text });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleStatusChange = async (
    grievanceId,
    status,
    aiAutoClosed = false,
    confirmPrematureOverride = false
  ) => {
    setActionBanner(null);
    const resDraft = resolveDrafts[grievanceId] || {
      corrective_action_note: "",
      work_order_ref: "",
      proof_photo_url: "",
      closureWarning: "",
      ai_draft_used: false,
      error: "",
    };

    if (status === "RESOLVED" && !aiAutoClosed) {
      const noteTrimmed = (resDraft.corrective_action_note || "").trim();
      if (noteTrimmed.length < 5) {
        setResolveDrafts({
          ...resolveDrafts,
          [grievanceId]: {
            ...resDraft,
            error: "Enter Corrective Action Taken (minimum 5 characters) before resolving.",
          },
        });
        return;
      }

      if (!confirmPrematureOverride) {
        setCheckingClosureId(grievanceId);
        try {
          const checkRes = await api.checkClosure(grievanceId, {
            corrective_action_note: noteTrimmed,
            work_order_ref: resDraft.work_order_ref?.trim() || undefined,
            proof_photo_url: resDraft.proof_photo_url?.trim() || undefined,
          });
          if (checkRes && !checkRes.adequate && checkRes.warning) {
            setResolveDrafts((prev) => ({
              ...prev,
              [grievanceId]: {
                ...(prev[grievanceId] || {}),
                closureWarning: checkRes.warning,
                closureMissing: checkRes.missing_points || [],
                error: "",
              },
            }));
            setCheckingClosureId("");
            return;
          }
        } catch {
          // Proceed if closure check endpoint unavailable; backend still guards resolve
        } finally {
          setCheckingClosureId("");
        }
      }
    }

    try {
      const res = await api.updateStatus(grievanceId, {
        status,
        officer_name: aiAutoClosed
          ? "ai_auto_closer_test"
          : authUser?.name || "District Review Officer",
        ai_auto_closed: aiAutoClosed,
        corrective_action_note:
          status === "RESOLVED" && !aiAutoClosed
            ? resDraft.corrective_action_note.trim()
            : undefined,
        work_order_ref:
          status === "RESOLVED" && !aiAutoClosed && resDraft.work_order_ref?.trim()
            ? resDraft.work_order_ref.trim()
            : undefined,
        proof_photo_url:
          status === "RESOLVED" && !aiAutoClosed && resDraft.proof_photo_url?.trim()
            ? resDraft.proof_photo_url.trim()
            : undefined,
        confirm_premature_override: Boolean(confirmPrematureOverride),
        closure_warning: resDraft.closureWarning || undefined,
        ai_draft_used: Boolean(resDraft.ai_draft_used),
        resolution_text:
          status === "RESOLVED" && !aiAutoClosed
            ? resDraft.corrective_action_note.trim()
            : undefined,
      });
      const updatedStatus = res?.grievance?.status || status;
      if (status === "RESOLVED") {
        setResolveDrafts((prev) => ({
          ...prev,
          [grievanceId]: {
            corrective_action_note: "",
            work_order_ref: "",
            proof_photo_url: "",
            closureWarning: "",
            closureMissing: [],
            draftReply: "",
            draftDisclaimer: "",
            ai_draft_used: false,
            error: "",
          },
        }));
      }
      showBanner("success", `Updated ${grievanceId} — Status: ${updatedStatus}.`);
      onRefresh();
    } catch (err) {
      if (err.status === 403 || aiAutoClosed) {
        setGuardrailAlert({
          id: Date.now(),
          grievanceId,
          detail:
            err.message ||
            "Safety Guardrail: Sensitive grievances can NEVER be auto-closed.",
          rule: "HARD_GUARDRAIL_NEVER_AUTO_CLOSE_SENSITIVE",
        });
        showBanner(
          "blocked",
          `Policy Guardrail Blocked (403) on ${grievanceId}: ${
            err.message || "Sensitive case cannot be auto-closed"
          }`
        );
      } else {
        showBanner("blocked", `Action Failed: ${err.message}`);
      }
      onRefresh();
    }
  };

  const handleDraftReply = async (grievanceId) => {
    setDraftingReplyId(grievanceId);
    try {
      const res = await api.draftReply(grievanceId);
      setResolveDrafts((prev) => {
        const cur = prev[grievanceId] || {};
        return {
          ...prev,
          [grievanceId]: {
            ...cur,
            draftReply: res.draft_reply || "",
            draftDisclaimer:
              res.disclaimer || "AI-Generated Draft — Review & Edit Before Signing",
            draftLanguage: res.language || "en",
            ai_draft_used: true,
            corrective_action_note:
              cur.corrective_action_note?.trim()
                ? cur.corrective_action_note
                : (res.draft_reply || "").slice(0, 480),
            error: "",
          },
        };
      });
    } catch (err) {
      showBanner("blocked", err?.message || "Failed to generate AI draft reply.");
    } finally {
      setDraftingReplyId("");
    }
  };

  const handleProofFileChange = (grievanceId, file) => {
    if (!file) return;
    if (file.size > 250 * 1024) {
      setResolveDrafts((prev) => ({
        ...prev,
        [grievanceId]: {
          ...(prev[grievanceId] || {}),
          error: "Proof image must be 250 KB or smaller (or paste an https:// photo URL).",
        },
      }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setResolveDrafts((prev) => ({
          ...prev,
          [grievanceId]: {
            ...(prev[grievanceId] || {}),
            proof_photo_url: reader.result,
            error: "",
          },
        }));
      }
    };
    reader.readAsDataURL(file);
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
      label: "Pending Review",
      val: pendingReviewCount,
      sub: `${grievances.length} total live tickets`,
      icon: ClipboardList,
      iconClass: "bg-[#9ED3DC]/40 text-[#36415A]",
      valColor: "text-[#36415A]",
      topBar: "bg-[#36415A]",
    },
    {
      label: "SLA At Risk / Breached",
      val: slaRiskCount,
      sub: "Priority escalation monitor",
      icon: AlertTriangle,
      iconClass: "bg-amber-50 text-[#B45309]",
      valColor: "text-[#B45309]",
      topBar: "bg-[#B45309]",
    },
    {
      label: "Sensitive (Protected)",
      val: sensitiveCount,
      sub: "Auto-close blocked · PII masked",
      icon: Lock,
      iconClass: "bg-rose-50 text-[#BE123C]",
      valColor: "text-[#BE123C]",
      topBar: "bg-[#BE123C]",
    },
    {
      label: "Duplicate Clusters",
      val: duplicateClusterCount,
      sub: `${kpis.incident_clusters_count ?? incidents.length} total cluster groups`,
      icon: GitMerge,
      iconClass: "bg-[#2A835F]/12 text-[#2A835F]",
      valColor: "text-[#2A835F]",
      topBar: "bg-[#2A835F]",
    },
  ];

  const filterOptions = [
    ["ALL", "All"],
    ["PENDING", "Pending"],
    ["SLA_ALERT", "SLA Risk"],
    ["ESCALATED", "Escalated"],
    ["SENSITIVE", "Sensitive"],
    ["CLUSTERS", "Clusters"],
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
                <span className="rounded-full border border-[#78BAC6] bg-[#9ED3DC]/30 px-3 py-1.5 font-mono text-[11px] font-bold text-[#36415A]">
                  {isDeptScopedOfficer
                    ? `Scope: ${scopedDepartmentName}`
                    : "Scope: District-Wide (Admin)"}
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
          {/* 4-Card KPI Summary Strip */}
          <motion.div
            variants={STAGGER_CONTAINER}
            initial="hidden"
            animate="visible"
            className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-4"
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
                    <span className="text-xs font-semibold text-[#36415A]/80">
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
                  <div className="mt-1.5 text-[11px] font-medium text-[#36415A]/65">
                    {tile.sub}
                  </div>
                </motion.div>
              );
            })}
          </motion.div>

          {/* AI Governance & Language Accuracy Panel */}
          {governance && (
            <section className={`p-5 ${cardClass}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#36415A]/15 pb-3.5">
                <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-normal text-[#36415A]">
                  <ShieldCheck className="h-4 w-4 text-[#2A835F]" />
                  AI Governance &amp; Language Accuracy
                </h3>
                <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                  <span className="rounded-md border border-[#36415A]/20 bg-[#F7FAFB] px-2.5 py-1 font-semibold text-[#36415A]">
                    Administrative Disposal Rate:{" "}
                    <strong className="font-mono text-[#36415A]">
                      {governance.outcome_metrics?.administrative_disposal_rate_pct ?? 0}%
                    </strong>{" "}
                    ({governance.outcome_metrics?.administrative_disposal_count ?? 0}/
                    {governance.outcome_metrics?.total_grievances ?? 0})
                  </span>
                  <span className="rounded-md border border-[#2A835F]/35 bg-[#ECFDF5] px-2.5 py-1 font-semibold text-[#2A835F]">
                    Citizen-Verified Outcome Rate:{" "}
                    <strong className="font-mono">
                      {governance.outcome_metrics?.citizen_verified_rate_pct ?? 0}%
                    </strong>{" "}
                    ({governance.outcome_metrics?.citizen_verified_count ?? 0}/
                    {governance.outcome_metrics?.administrative_disposal_count ?? 0})
                  </span>
                </div>
              </div>

              <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {["MR", "HI", "EN", "OTHER"].map((langCode) => {
                  const row = governance.language_accuracy?.[langCode] || {
                    total_cases: 0,
                    ai_agreement_rate_pct: 0,
                    human_override_rate_pct: 0,
                    avg_confidence: 0,
                  };
                  const langLabel =
                    langCode === "MR"
                      ? "Marathi (MR)"
                      : langCode === "HI"
                      ? "Hindi (HI)"
                      : langCode === "EN"
                      ? "English (EN)"
                      : "Other / Auto";
                  return (
                    <div
                      key={langCode}
                      className="rounded-xl border border-[#36415A]/15 bg-[#F7FAFB] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#36415A]">{langLabel}</span>
                        <span className="font-mono text-[11px] font-bold tabular-nums text-[#36415A]/75">
                          {row.total_cases} case{row.total_cases === 1 ? "" : "s"}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between font-mono text-[11px] tabular-nums">
                        <span className="font-semibold text-[#2A835F]">
                          AI Agree: {row.ai_agreement_rate_pct}%
                        </span>
                        <span className="font-semibold text-[#B45309]">
                          Override: {row.human_override_rate_pct}%
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] font-mono tabular-nums text-[#36415A]/70">
                        Avg Conf: {(Number(row.avg_confidence || 0) * 100).toFixed(0)}%
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Persistent Inline Policy Guardrail Blocked (403) Banner */}
          <AnimatePresence>
            {guardrailAlert && (
              <motion.div
                key={guardrailAlert.id}
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                role="alert"
                className="flex flex-col gap-3 rounded-2xl border-[1.5px] border-rose-400 bg-rose-50/95 p-4 text-xs text-[#BE123C] shadow-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#BE123C] text-white">
                    <ShieldAlert className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold">
                        Policy Guardrail Blocked (403)
                      </span>
                      <span className="rounded border border-rose-300 bg-white px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#BE123C]">
                        {guardrailAlert.grievanceId}
                      </span>
                      <span className="rounded border border-rose-300 bg-rose-100/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#BE123C]">
                        {guardrailAlert.rule}
                      </span>
                    </div>
                    <p className="mt-1 font-medium text-rose-950">
                      {guardrailAlert.detail}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setGuardrailAlert(null)}
                  className="inline-flex shrink-0 items-center gap-1 self-start rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#BE123C] transition-colors duration-150 hover:bg-rose-100 sm:self-center"
                >
                  <X className="h-3.5 w-3.5" />
                  Dismiss
                </button>
              </motion.div>
            )}
          </AnimatePresence>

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

          {/* Search & Sliding Pill Filter Bar */}
          <div className="flex flex-col gap-3 rounded-xl border border-[#36415A]/20 bg-white px-4 py-3 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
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

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-[240px] flex-1 sm:w-72 sm:flex-none">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#36415A]/55" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search GRV-2026-..., category, dept, locality..."
                  className="w-full rounded-lg border-[1.5px] border-[#36415A]/45 bg-[#FCFEFE] py-1.5 pl-8 pr-8 text-xs text-[#36415A] placeholder:text-[#36415A]/45 hover:border-[#36415A]/70 focus:border-[#2A835F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear queue search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#36415A]/60 hover:bg-[#9ED3DC]/30 hover:text-[#36415A]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <span className="font-mono text-[11px] font-semibold text-[#36415A]/70 tabular-nums">
                Showing {filtered.length} of {grievances.length}
              </span>
            </div>
          </div>

          {/* Grievance Review Cards */}
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#36415A]/30 bg-white p-10 text-center">
              <p className="text-sm font-semibold text-[#36415A]">
                {grievances.length === 0
                  ? "No grievances filed in the queue yet."
                  : "No grievances match the current filter or search query."}
              </p>
              {(filterPolicy !== "ALL" || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterPolicy("ALL");
                    setSearchQuery("");
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#36415A]/25 bg-[#F7FAFB] px-3 py-1.5 text-xs font-semibold text-[#36415A] hover:bg-[#9ED3DC]/30"
                >
                  Reset Filters
                </button>
              )}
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
                  g.status === "RESOLVED" ||
                  g.status === "PROPOSED_RESOLUTION" ||
                  g.status === "AUTO_RESOLVED";
                const linkedIncident = g.incident_id
                  ? incidentById[g.incident_id]
                  : null;
                const duplicateCount =
                  linkedIncident?.ticket_count ||
                  linkedIncident?.linked_grievances?.length ||
                  0;
                const isGuardrailHighlighted =
                  guardrailAlert?.grievanceId === g.grievance_id;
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
                    className={`relative overflow-hidden p-5 pl-6 ${cardClass} ${
                      isGuardrailHighlighted
                        ? "ring-2 ring-rose-400 ring-offset-2"
                        : ""
                    }`}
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
                            Priority {g.priority_score}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                              g.sla_breach_risk
                                ? "border-amber-300 bg-amber-50 text-[#B45309]"
                                : "border-[#2A835F]/30 bg-[#2A835F]/10 text-[#2A835F]"
                            }`}
                          >
                            <Clock className="h-3 w-3" />
                            {formatSlaAge(g.submission_date)} · SLA {g.sla_days}d
                          </span>
                          {duplicateCount > 1 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#78BAC6] bg-[#9ED3DC]/35 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#36415A]">
                              <GitMerge className="h-3 w-3 text-[#2A835F]" />
                              {duplicateCount} in cluster
                            </span>
                          )}
                          {g.sensitive && (
                            <StatusBadge status="SENSITIVE" icon={ShieldAlert} />
                          )}
                          {g.identity_hiding && (
                            <StatusBadge status="IDENTITY HIDDEN" icon={Lock} />
                          )}
                          {Number(g.escalation_level) === 1 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-bold text-[#B45309]">
                              L1 Escalated
                            </span>
                          )}
                          {Number(g.escalation_level) >= 2 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 font-mono text-[10px] font-bold text-[#BE123C]">
                              L2 Nodal Escalation
                            </span>
                          )}
                          {g.human_overridden && (
                            <span
                              title={`Overridden via ${g.override_source || "Human Review"}`}
                              className="rounded-md border border-[#78BAC6] bg-[#9ED3DC]/30 px-2 py-0.5 font-mono text-[10px] font-bold text-[#36415A]"
                            >
                              Human Override ({(g.override_fields || []).join(", ") || "routed"})
                            </span>
                          )}
                        </div>

                        <div className="mt-2 text-xs text-[#36415A]/75">
                          <span className="font-semibold text-[#36415A]">
                            {g.category} — {g.subcategory}
                          </span>{" "}
                          · {g.department_name || g.department_id} ·{" "}
                          {g.broad_location_locality}, {g.broad_location_taluka}
                        </div>
                      </div>

                      <motion.button
                        whileTap={{ scale: 0.985 }}
                        type="button"
                        onClick={() => onOpenTrace(g.grievance_id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#36415A]/25 bg-[#F7FAFB] px-3 py-1.5 text-xs font-semibold text-[#36415A] transition-colors duration-150 hover:border-[#9ED3DC] hover:bg-[#9ED3DC]/30"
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
                          {(g.corrective_action_note || g.resolution_text) && (
                            <div className="mt-2.5 space-y-1 rounded-lg border border-[#2A835F]/35 bg-[#2A835F]/10 p-2.5 text-[#2A835F]">
                              <div>
                                <b>
                                  {g.status === "PROPOSED_RESOLUTION" ||
                                  g.status === "AUTO_RESOLVED"
                                    ? "AI Proposed Resolution — Awaiting Verification:"
                                    : "Corrective Action Taken:"}
                                </b>{" "}
                                {g.corrective_action_note || g.resolution_text}
                              </div>
                              {(g.resolved_by || g.work_order_ref) && (
                                <div className="text-[11px] text-[#36415A]/80">
                                  {g.resolved_by ? `By ${g.resolved_by}` : ""}{" "}
                                  {g.work_order_ref ? `· Ref: ${g.work_order_ref}` : ""}
                                </div>
                              )}
                              {g.proof_photo_url && (
                                <div className="mt-1.5 flex items-center gap-2 rounded-md border border-[#2A835F]/25 bg-white p-1.5">
                                  <img
                                    src={g.proof_photo_url}
                                    alt="Officer after-work proof"
                                    className="h-10 w-10 rounded object-cover"
                                  />
                                  <span className="text-[11px] font-medium text-[#36415A]">
                                    After-Work Proof Photo attached
                                  </span>
                                </div>
                              )}
                            </div>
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
                          {isDeptScopedOfficer ? (
                            <div className="rounded-lg border border-[#36415A]/20 bg-white px-2.5 py-2 text-xs font-semibold text-[#36415A]">
                              Department: {scopedDepartmentName}
                            </div>
                          ) : (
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
                          )}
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

                        <div className="space-y-2 border-t border-[#36415A]/15 pt-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="block text-[11px] font-semibold text-[#36415A]">
                              Corrective Action Taken (required to resolve)
                            </label>
                            <button
                              type="button"
                              disabled={draftingReplyId === g.grievance_id}
                              onClick={() => handleDraftReply(g.grievance_id)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#78BAC6] bg-[#9ED3DC]/30 px-2 py-1 text-[11px] font-semibold text-[#36415A] transition-colors hover:bg-[#9ED3DC]/50 disabled:opacity-60"
                            >
                              <Sparkles className="h-3 w-3 text-[#2A835F]" />
                              {draftingReplyId === g.grievance_id
                                ? "Drafting..."
                                : "Generate Draft Reply"}
                            </button>
                          </div>
                          <AnimatePresence initial={false}>
                            {resolveDrafts[g.grievance_id]?.draftDisclaimer && (
                              <motion.div
                                key="draft-disclaimer"
                                variants={DISCLOSURE_VARIANTS}
                                initial="initial"
                                animate="animate"
                                exit="exit"
                                className="rounded-md border border-[#78BAC6] bg-[#9ED3DC]/25 px-2.5 py-1 text-[10px] font-semibold text-[#36415A]"
                              >
                                {resolveDrafts[g.grievance_id].draftDisclaimer}
                              </motion.div>
                            )}
                          </AnimatePresence>
                          <textarea
                            rows={2}
                            maxLength={500}
                            value={
                              resolveDrafts[g.grievance_id]?.corrective_action_note || ""
                            }
                            onChange={(e) =>
                              setResolveDrafts({
                                ...resolveDrafts,
                                [g.grievance_id]: {
                                  ...(resolveDrafts[g.grievance_id] || {}),
                                  corrective_action_note: e.target.value,
                                  closureWarning: "",
                                  error: "",
                                },
                              })
                            }
                            placeholder="Document field action taken (min 5 chars)..."
                            className="w-full rounded-lg border-[1.5px] border-[#36415A]/45 bg-white px-2.5 py-1.5 text-xs text-[#36415A] placeholder:text-[#36415A]/45 focus:border-[#2A835F] focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
                          />
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              maxLength={64}
                              value={resolveDrafts[g.grievance_id]?.work_order_ref || ""}
                              onChange={(e) =>
                                setResolveDrafts({
                                  ...resolveDrafts,
                                  [g.grievance_id]: {
                                    ...(resolveDrafts[g.grievance_id] || {}),
                                    work_order_ref: e.target.value,
                                  },
                                })
                              }
                              placeholder="Work-Order Ref (e.g. WO-1234)"
                              className="w-full rounded-lg border-[1.5px] border-[#36415A]/35 bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#36415A] placeholder:text-[#36415A]/45 focus:border-[#2A835F] focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
                            />
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                maxLength={200000}
                                value={resolveDrafts[g.grievance_id]?.proof_photo_url || ""}
                                onChange={(e) =>
                                  setResolveDrafts({
                                    ...resolveDrafts,
                                    [g.grievance_id]: {
                                      ...(resolveDrafts[g.grievance_id] || {}),
                                      proof_photo_url: e.target.value,
                                      error: "",
                                    },
                                  })
                                }
                                placeholder="After-Work Proof Photo URL"
                                className="w-full rounded-lg border-[1.5px] border-[#36415A]/35 bg-white px-2.5 py-1.5 text-[11px] text-[#36415A] placeholder:text-[#36415A]/45 focus:border-[#2A835F] focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
                              />
                              <label
                                title="Upload proof photo (max 250 KB)"
                                className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-[#36415A]/30 bg-white p-1.5 text-[#36415A] hover:bg-[#9ED3DC]/30"
                              >
                                <Upload className="h-3.5 w-3.5" />
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  className="hidden"
                                  onChange={(e) =>
                                    handleProofFileChange(
                                      g.grievance_id,
                                      e.target.files?.[0]
                                    )
                                  }
                                />
                              </label>
                            </div>
                          </div>
                          {resolveDrafts[g.grievance_id]?.proof_photo_url && (
                            <div className="flex items-center gap-2 rounded-lg border border-[#2A835F]/30 bg-white p-1.5">
                              <img
                                src={resolveDrafts[g.grievance_id].proof_photo_url}
                                alt="Proof preview"
                                className="h-10 w-10 rounded object-cover"
                              />
                              <span className="text-[11px] font-medium text-[#2A835F]">
                                After-Work Proof Photo ready
                              </span>
                            </div>
                          )}
                          <AnimatePresence initial={false}>
                            {resolveDrafts[g.grievance_id]?.closureWarning && (
                              <motion.div
                                key="premature-closure-warning"
                                variants={DISCLOSURE_VARIANTS}
                                initial="initial"
                                animate="animate"
                                exit="exit"
                                role="alert"
                                className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-[#92400E]"
                              >
                                <div className="font-bold">Premature Closure Warning</div>
                                <div>{resolveDrafts[g.grievance_id].closureWarning}</div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleStatusChange(
                                      g.grievance_id,
                                      "RESOLVED",
                                      false,
                                      true
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-500 bg-white px-2.5 py-1 font-bold text-[#92400E] hover:bg-amber-100"
                                >
                                  Confirm Resolve Anyway
                                </button>
                              </motion.div>
                            )}
                          </AnimatePresence>
                          {resolveDrafts[g.grievance_id]?.error && (
                            <div
                              role="alert"
                              className="rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#BE123C]"
                            >
                              {resolveDrafts[g.grievance_id].error}
                            </div>
                          )}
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
                            disabled={checkingClosureId === g.grievance_id}
                            onClick={() =>
                              handleStatusChange(g.grievance_id, "RESOLVED", false)
                            }
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />{" "}
                            {checkingClosureId === g.grievance_id
                              ? "Checking Closure..."
                              : "Officer Resolve"}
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
