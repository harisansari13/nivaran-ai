import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  Database,
  FileSearch,
  GitMerge,
  History,
  Lock,
  LogOut,
  MapPin,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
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
import CitizenPortal from "./CitizenPortal";
import FieldVerificationCard from "./FieldVerificationCard";
import GisOperationsView from "./GisOperationsView";
import HotspotsView from "./HotspotsView";
import PolicyManagerView from "./PolicyManagerView";
import LinkedTasksCard from "./LinkedTasksCard";
import SimulatedClockBar from "./SimulatedClockBar";
import {
  DisplacementButton,
  DynamicIslandStatus,
  SkeletonBlock,
  StatusBadge,
} from "./ui/Primitives";

const cardClass =
  "rounded-xl border border-[#E2E8EE] bg-white shadow-[0_1px_2px_rgba(16,43,67,0.04)]";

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
  workOrders = [],
  auditLogs = [],
  categories = [],
  onRefresh,
  onOpenTrace,
}) {
  const [panelSection, setPanelSection] = useState("queue");
  const [railExpanded, setRailExpanded] = useState(true);
  const [expandedCardIds, setExpandedCardIds] = useState({});
  const [governanceOpen, setGovernanceOpen] = useState(false);
  const [queuePage, setQueuePage] = useState(1);
  const QUEUE_PAGE_SIZE = 25;
  const [filterPolicy, setFilterPolicy] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [actionBanner, setActionBanner] = useState(null);
  const [guardrailAlert, setGuardrailAlert] = useState(null);
  const [assignDrafts, setAssignDrafts] = useState({});
  const [resolveDrafts, setResolveDrafts] = useState({});
  const [draftingReplyId, setDraftingReplyId] = useState("");
  const [checkingClosureId, setCheckingClosureId] = useState("");
  const [expandedTaskIds, setExpandedTaskIds] = useState({});
  const [clockRefreshSignal, setClockRefreshSignal] = useState(0);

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
        (c) => (c.ticket_count || 0) > 1 || (c.linked_grievances || []).length > 1
      ),
    [incidents]
  );

  const duplicateClusterCount = multiClusters.length;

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

  const regularCount = useMemo(
    () => (grievances || []).filter((g) => !g.sensitive).length,
    [grievances]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = (grievances || []).filter((g) => {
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
      if (filterPolicy === "REGULAR" && g.sensitive) {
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
    // Stable sort: Sensitive cases always appear first
    return [...list].sort(
      (a, b) => Number(Boolean(b.sensitive)) - Number(Boolean(a.sensitive))
    );
  }, [grievances, filterPolicy, searchQuery, incidentById]);

  const totalQueuePages = Math.max(1, Math.ceil(filtered.length / QUEUE_PAGE_SIZE));
  const safeQueuePage = Math.min(queuePage, totalQueuePages);
  const queueStartIdx = (safeQueuePage - 1) * QUEUE_PAGE_SIZE;
  const paginatedGrievances = filtered.slice(queueStartIdx, queueStartIdx + QUEUE_PAGE_SIZE);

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
      category_id: g.category_id,
    };
    setActionBanner(null);
    try {
      const res = await api.assignGrievance(g.grievance_id, {
        department_id: draft.department_id,
        assigned_officer: draft.assigned_officer,
        category_id:
          draft.category_id && draft.category_id !== g.category_id
            ? draft.category_id
            : undefined,
        officer_name: "District Nodal Officer",
      });
      const updatedStatus = res?.grievance?.status || g.status;
      showBanner(
        "success",
        `Updated ${g.grievance_id} — Dept: ${draft.department_id}${
          draft.category_id && draft.category_id !== g.category_id
            ? `, Category: ${draft.category_id}`
            : ""
        } (${draft.assigned_officer}) · Status: ${updatedStatus}.`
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
        `Work-Order ${res.work_order.work_order_id} dispatched to ${res.work_order.mock_webhook_id} — Status: ${res.work_order.status}.`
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
      iconClass: "bg-[#DCEBF3]/40 text-[#0F2942]",
      valColor: "text-[#0F2942]",
      topBar: "bg-[#0F2942]",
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
      sub: "Auto-close blocked",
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
      iconClass: "bg-[#0D7A5F]/12 text-[#0D7A5F]",
      valColor: "text-[#0D7A5F]",
      topBar: "bg-[#0D7A5F]",
    },
  ];

  const filterOptions = [
    ["ALL", `All (${grievances.length})`],
    ["SENSITIVE", `Sensitive (${sensitiveCount})`],
    ["REGULAR", `Regular (${regularCount})`],
    ["PENDING", "Pending"],
    ["SLA_ALERT", "SLA Risk"],
    ["ESCALATED", "Escalated"],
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
                : "border-[#0D7A5F]/40 bg-[#ECFDF5] text-[#0D7A5F]"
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
              className="inline-flex items-center gap-1 rounded-md border border-[#0F2942]/25 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F2942] transition-colors duration-150 hover:bg-[#DCEBF3]/25"
            >
              <X className="h-3.5 w-3.5" /> Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8EE] pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#102B43] text-white">
            <ClipboardList className="h-4 w-4" />
          </span>
          <h2 className="truncate font-display text-lg font-bold tracking-tight text-[#102B43]">
            {authUser
              ? {
                  queue: "Review Queue",
                  track: "Track Status",
                  gis: "GIS District Map",
                  workorders: "Work-Orders",
                  audit: "Audit Logs",
                  datasets: "Datasets & RAG",
                  hotspots: "Hotspots & Causes",
                  policy: "Policy Manager",
                }[panelSection] || "Officer Panel"
              : "Officer Panel"}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <DynamicIslandStatus
            health={health}
            activeReviewCount={activeReviewCount}
          />
          {authUser && (
            <>
              <div className="hidden flex-wrap items-center gap-2 px-1 text-xs text-[#475569] sm:flex">
                <span className="font-semibold text-[#102B43]">{authUser.name}</span>
                <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                <span className="font-mono font-semibold text-[#0A6651]">{authUser.role}</span>
                <span aria-hidden="true" className="text-[#CBD5E1]">|</span>
                <span className="font-mono font-medium text-[#475569]">
                  {isDeptScopedOfficer
                    ? `Scope: ${scopedDepartmentName}`
                    : "Scope: District-Wide (Admin)"}
                </span>
              </div>
              <DisplacementButton type="button" variant="secondary" onClick={onRefresh}>
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </DisplacementButton>
              <div className="lg:hidden">
                <DisplacementButton type="button" variant="secondary" onClick={onSignOut}>
                  <LogOut className="h-3.5 w-3.5" /> Sign Out
                </DisplacementButton>
              </div>
            </>
          )}
        </div>
      </div>

      {!authUser ? (
        <motion.div
          key="officer-auth-gate"
          initial={{ opacity: 0, y: 14, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.28, ease: EASE_SMOOTH }}
          className="py-6"
        >
          <AuthCard
            title="Officer Panel Sign-In"
            subtitle="Sign in with Officer or Admin credentials to access the Review Queue, GIS District Map, Work-Orders, Audit Logs, and Dataset Manager."
            onAuthenticated={onAuthenticated}
          />
        </motion.div>
      ) : (
        <motion.div
          key="officer-command-center"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: EASE_SMOOTH }}
          className="relative flex flex-col gap-5 lg:flex-row lg:items-start"
        >
          {/* Spatial Side Rail (fits 1366x768, no empty height stretching) */}
          <aside
            aria-label="Officer Command Sidebar"
            style={{ width: railExpanded ? 228 : 68 }}
            className="officer-rail-smooth sticky top-[84px] z-20 hidden max-h-[calc(100vh-6rem)] shrink-0 flex-col justify-between overflow-y-auto overflow-x-hidden rounded-xl border border-[#E2E8EE] bg-white p-2 shadow-[0_1px_2px_rgba(16,43,67,0.04)] lg:flex"
          >
              <div className="space-y-1">
                <div
                  className={`mb-1.5 flex h-9 items-center border-b border-[#E2E8EE] pb-1.5 ${
                    railExpanded ? "justify-between gap-2 px-1.5" : "justify-center"
                  }`}
                >
                  {railExpanded && (
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#102B43] text-xs font-bold text-white">
                        O
                      </span>
                      <div className="officer-rail-label min-w-0 whitespace-nowrap">
                        <p className="text-xs font-semibold leading-tight text-[#102B43]">
                          Command Center
                        </p>
                      </div>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setRailExpanded((v) => !v)}
                    aria-label={railExpanded ? "Collapse sidebar" : "Expand sidebar"}
                    title={railExpanded ? "Collapse sidebar" : "Expand sidebar"}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#E2E8EE] bg-[#F5F8FA] text-[#102B43] transition-colors hover:border-[#10866B] hover:bg-white"
                  >
                    <ChevronRight
                      className={`h-3.5 w-3.5 transition-transform duration-150 ${
                        railExpanded ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                </div>

                {[
                  {
                    id: "queue",
                    label: "Review Queue",
                    icon: ClipboardList,
                    group: "Operations",
                  },
                  {
                    id: "track",
                    label: "Track Status",
                    icon: FileSearch,
                    group: "Operations",
                  },
                  {
                    id: "gis",
                    label: "GIS District Map",
                    icon: MapPin,
                    group: "Maps & Logs",
                  },
                  {
                    id: "workorders",
                    label: "Work-Orders",
                    icon: Wrench,
                    group: "Maps & Logs",
                  },
                  {
                    id: "audit",
                    label: "Audit Logs",
                    icon: History,
                    group: "Maps & Logs",
                  },
                  {
                    id: "datasets",
                    label: "Datasets & RAG",
                    icon: Database,
                    group: "Maps & Logs",
                  },
                  {
                    id: "hotspots",
                    label: "Hotspots & Causes",
                    icon: TrendingUp,
                    group: "Maps & Logs",
                  },
                  {
                    id: "policy",
                    label: "Policy Manager",
                    icon: ShieldCheck,
                    group: "Maps & Logs",
                  },
                ].map((item, idx, arr) => {
                  const Icon = item.icon;
                  const active = panelSection === item.id;
                  const showDivider = idx > 0 && item.group !== arr[idx - 1].group;
                  return (
                    <React.Fragment key={item.id}>
                      {showDivider && (
                        <div className="my-1.5 border-t border-[#E2E8EE] pt-1.5">
                          <p
                            className={`officer-rail-label h-4 overflow-hidden whitespace-nowrap px-2.5 text-xs font-semibold uppercase tracking-wider text-[#667786] ${
                              railExpanded ? "opacity-100" : "hidden"
                            }`}
                          >
                            Maps &amp; Logs
                          </p>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setPanelSection(item.id)}
                        title={railExpanded ? undefined : item.label}
                        className={`relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A6651]/40 ${
                          active
                            ? "bg-[#102B43] text-white"
                            : "text-[#475569] hover:bg-[#F5F8FA] hover:text-[#102B43]"
                        }`}
                      >
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-[#10866B]"
                          />
                        )}
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? "text-white" : "text-[#667786]"
                          }`}
                        />
                        <span
                          className={`officer-rail-label overflow-hidden whitespace-nowrap ${
                            railExpanded ? "translate-x-0 opacity-100" : "-translate-x-1 opacity-0"
                          }`}
                        >
                          {item.label}
                        </span>
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>

              <div className="mt-4 space-y-2.5 border-t border-[#E2E8EE] pt-3">
                <div className="flex items-center gap-2.5 px-1.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#0A6651]/25 bg-[#0A6651]/10 font-mono text-xs font-bold text-[#0A6651]">
                    {(authUser.name || "O").slice(0, 1).toUpperCase()}
                  </span>
                  <div
                    className={`officer-rail-label min-w-0 flex-1 overflow-hidden whitespace-nowrap ${
                      railExpanded ? "translate-x-0 opacity-100" : "hidden"
                    }`}
                  >
                    <p className="truncate text-xs font-semibold text-[#102B43]">
                      {authUser.name}
                    </p>
                    <p className="font-mono text-[11px] font-medium text-[#0A6651]">
                      {authUser.role}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  title={railExpanded ? undefined : "Sign Out"}
                  className="flex w-full items-center gap-2.5 rounded-lg border border-[#E2E8EE] bg-[#F5F8FA] px-3 py-2 text-xs font-semibold text-[#102B43] transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-[#BE123C]"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" />
                  <span
                    className={`officer-rail-label overflow-hidden whitespace-nowrap ${
                      railExpanded ? "translate-x-0 opacity-100" : "hidden"
                    }`}
                  >
                    Sign Out
                  </span>
                </button>
              </div>
          </aside>

          {/* Mobile / Tablet Compact Switcher (< lg) */}
          <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#0F2942]/15 bg-white p-1.5 shadow-sm lg:hidden">
            {[
              { id: "queue", label: "Review Queue", icon: ClipboardList },
              { id: "track", label: "Track Status", icon: FileSearch },
              { id: "gis", label: "GIS Map", icon: MapPin },
              { id: "workorders", label: `Work-Orders (${workOrders.length})`, icon: Wrench },
              { id: "audit", label: `Audit Logs (${auditLogs.length})`, icon: History },
              { id: "datasets", label: "Datasets & RAG", icon: Database },
              { id: "hotspots", label: "Hotspots", icon: TrendingUp },
              { id: "policy", label: "Policy", icon: ShieldCheck },
            ].map((item) => {
              const Icon = item.icon;
              const active = panelSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPanelSection(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-[#0F2942] text-white"
                      : "text-[#0F2942]/80 hover:bg-[#DCEBF3]/25"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Main Active Panel Content */}
          <div className="min-w-0 flex-1 space-y-6">
            <AnimatePresence mode="wait">
              {panelSection === "track" ? (
                <motion.div
                  key="panel-track"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                  className="rounded-xl border border-[#E2E8EE] bg-white p-5 sm:p-6"
                >
                  <CitizenPortal
                    categories={categories}
                    onSubmitted={onRefresh}
                    onOpenTrace={onOpenTrace}
                    activeView="track"
                  />
                </motion.div>
              ) : panelSection === "policy" ? (
                <motion.div
                  key="panel-policy"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                >
                  <PolicyManagerView />
                </motion.div>
              ) : panelSection === "hotspots" ? (
                <motion.div
                  key="panel-hotspots"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                >
                  <HotspotsView />
                </motion.div>
              ) : panelSection !== "queue" ? (
                <motion.div
                  key={`panel-${panelSection}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                >
                  <GisOperationsView
                    embedded
                    controlledSubTab={panelSection}
                    onSubTabChange={(next) => setPanelSection(next)}
                    authUser={authUser}
                    onAuthenticated={onAuthenticated}
                    onSignOut={onSignOut}
                    analytics={analytics}
                    workOrders={workOrders}
                    auditLogs={auditLogs}
                    categories={categories}
                    departments={departments}
                    onRefresh={onRefresh}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="panel-queue"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                  className="space-y-6"
                >
          {/* Extension 07: Simulated Clock Bar (Demo Mode) */}
          <SimulatedClockBar
            onClockChange={() => {
              setClockRefreshSignal((n) => n + 1);
              onRefresh?.();
            }}
          />

          {/* Enterprise KPI Overview — 4 Equal-Height Scannable StatCards */}
          <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {kpiCards.map((tile, i) => {
              const Icon = tile.icon;
              const filterTarget =
                i === 0 ? "PENDING" : i === 1 ? "SLA_ALERT" : i === 2 ? "SENSITIVE" : "CLUSTERS";
              const isSelected = filterPolicy === filterTarget;
              return (
                <button
                  key={tile.label}
                  type="button"
                  onClick={() => {
                    setFilterPolicy(filterTarget);
                    setQueuePage(1);
                  }}
                  className={`relative flex h-full flex-col justify-between overflow-hidden rounded-xl border bg-white p-4 text-left transition-colors duration-150 ${
                    isSelected
                      ? "border-[#102B43] ring-1 ring-[#102B43]/15"
                      : "border-[#E2E8EE] hover:border-[#10866B]/45"
                  }`}
                >
                  <div
                    aria-hidden="true"
                    className={`absolute inset-x-0 top-0 h-0.5 ${tile.topBar}`}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#667786]">
                      {tile.label}
                    </span>
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tile.iconClass}`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                  </div>
                  <div
                    className={`mt-3 font-mono text-3xl font-bold tracking-tight tabular-nums ${tile.valColor}`}
                  >
                    {tile.val}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-xs text-[#667786]">
                    <span>{tile.sub}</span>
                    <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-[#102B43]">
                      {isSelected ? "Active" : "View"}
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* AI Governance & Language Accuracy Panel (Collapsed by default) */}
          {governance && (
            <section className={`overflow-hidden ${cardClass}`}>
              <button
                type="button"
                aria-expanded={governanceOpen}
                onClick={() => setGovernanceOpen((v) => !v)}
                className="flex w-full flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-left transition-colors hover:bg-[#F5F8FA]"
              >
                <span className="flex items-center gap-2 font-display text-sm font-semibold text-[#102B43]">
                  <ShieldCheck className="h-4 w-4 text-[#0A6651]" />
                  AI Governance &amp; Language Accuracy
                </span>
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#475569]">
                  <span>
                    Disposal {governance.outcome_metrics?.administrative_disposal_rate_pct ?? 0}% · Verified{" "}
                    {governance.outcome_metrics?.citizen_verified_rate_pct ?? 0}%
                  </span>
                  {governanceOpen ? (
                    <ChevronUp className="h-4 w-4 text-[#102B43]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-[#102B43]" />
                  )}
                </span>
              </button>

              {governanceOpen && (
              <div className="border-t border-[#E2E8EE] px-5 pb-5 pt-3.5">
                <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                  <span className="rounded-md border border-[#E2E8EE] bg-[#F5F8FA] px-2.5 py-1 font-semibold text-[#102B43]">
                    Administrative Disposal Rate:{" "}
                    <strong className="font-mono text-[#102B43]">
                      {governance.outcome_metrics?.administrative_disposal_rate_pct ?? 0}%
                    </strong>{" "}
                    ({governance.outcome_metrics?.administrative_disposal_count ?? 0}/
                    {governance.outcome_metrics?.total_grievances ?? 0})
                  </span>
                  <span className="rounded-md border border-[#0A6651]/30 bg-[#ECFDF5] px-2.5 py-1 font-semibold text-[#0A6651]">
                    Citizen-Verified Outcome Rate:{" "}
                    <strong className="font-mono">
                      {governance.outcome_metrics?.citizen_verified_rate_pct ?? 0}%
                    </strong>{" "}
                    ({governance.outcome_metrics?.citizen_verified_count ?? 0}/
                    {governance.outcome_metrics?.administrative_disposal_count ?? 0})
                  </span>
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
                      className="rounded-xl border border-[#0F2942]/15 bg-[#F1F5F9] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#102B43]">{langLabel}</span>
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#475569]">
                          {row.total_cases} case{row.total_cases === 1 ? "" : "s"}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between font-mono text-xs tabular-nums">
                        <span className="font-semibold text-[#0A6651]">
                          AI Agree: {row.ai_agreement_rate_pct}%
                        </span>
                        <span className="font-semibold text-[#B45309]">
                          Override: {row.human_override_rate_pct}%
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-xs tabular-nums text-[#475569]">
                        Avg Conf: {(Number(row.avg_confidence || 0) * 100).toFixed(0)}%
                      </div>
                    </div>
                  );
                })}
              </div>
              </div>
              )}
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
                  <div className="border-b border-[#0F2942]/15 pb-3.5">
                    <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-normal text-[#0F2942]">
                      <AlertOctagon className="h-4 w-4 text-[#B45309]" />
                      SLA Breach Alerts ({slaAlerts.length})
                    </h3>
                  </div>
                  <div className="mt-3.5 space-y-2.5">
                    {slaAlerts.slice(0, 4).map((a) => (
                      <div
                        key={a.grievance_id}
                        className="rounded-xl border border-[#0F2942]/15 bg-[#F1F5F9] p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span className="font-mono tabular-nums text-[#0F2942]">
                            {a.grievance_id} · {a.taluka}
                          </span>
                          <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-[#B45309]">
                            SLA Risk
                          </span>
                        </div>
                        <p className="mt-1.5 leading-relaxed text-[#0F2942]/80">
                          {String(a.sla_alert_reason || "").replace(
                            /,?\s*0\/0 historical SLA breaches/gi,
                            ""
                          )}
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
                  <div className="border-b border-[#0F2942]/15 pb-3.5">
                    <h3 className="flex items-center gap-2 font-display text-sm font-semibold tracking-normal text-[#0F2942]">
                      <GitMerge className="h-4 w-4 text-[#0D7A5F]" />
                      Incident Clusters
                    </h3>
                  </div>
                  <div className="mt-3.5 space-y-2.5">
                    {multiClusters.slice(0, 4).map((cl) => (
                      <div
                        key={cl.incident_id}
                        className="rounded-xl border border-[#0F2942]/15 bg-[#F1F5F9] p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-bold tabular-nums text-[#0F2942]">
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
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#0D7A5F]/35 bg-[#0D7A5F]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#0D7A5F]">
                              Confirmed
                            </span>
                          )}
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {(cl.linked_grievances || []).map((m) => (
                            <span
                              key={m.grievance_id}
                              className="rounded-md border border-[#DCEBF3] bg-[#DCEBF3]/30 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[#0F2942]"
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
          <div className="flex flex-col gap-3 rounded-xl border border-[#0F2942]/20 bg-white px-4 py-3 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {filterOptions.map(([key, label]) => {
                const active = filterPolicy === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setFilterPolicy(key);
                      setQueuePage(1);
                    }}
                    className={`relative z-10 rounded-lg px-3 py-1.5 text-xs font-semibold tracking-normal transition-colors duration-150 ${
                      active ? "text-white" : "text-[#0F2942]/80 hover:bg-[#DCEBF3]/25 hover:text-[#0F2942]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="queue-filter-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 -z-10 rounded-lg bg-[#0F2942] shadow-2xs"
                      />
                    )}
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-[240px] flex-1 sm:w-72 sm:flex-none">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#0F2942]/55" />
                <input
                  type="text"
                  aria-label="Search grievances"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setQueuePage(1);
                  }}
                  placeholder="Search ID, category, dept, locality..."
                  className="w-full rounded-lg border-[1.5px] border-[#0F2942]/45 bg-[#FFFFFF] py-1.5 pl-8 pr-8 text-xs text-[#0F2942] placeholder:text-[#0F2942]/45 hover:border-[#0F2942]/70 focus:border-[#0D7A5F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCEBF3]/70"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear queue search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#0F2942]/60 hover:bg-[#DCEBF3]/30 hover:text-[#0F2942]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <span className="font-mono text-xs font-semibold text-[#475569] tabular-nums">
                {filtered.length === 0
                  ? `Showing 0 of ${grievances.length}`
                  : `Showing ${queueStartIdx + 1}–${Math.min(
                      queueStartIdx + QUEUE_PAGE_SIZE,
                      filtered.length
                    )} of ${filtered.length}`}
              </span>
            </div>
          </div>

          {/* Grievance Review Cards (Loading / Empty / List) */}
          {!analytics && grievances.length === 0 ? (
            <div className="space-y-3" aria-busy="true" aria-label="Loading grievance queue">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="rounded-xl border border-[#E2E8EE] bg-white p-5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex-1 space-y-2.5">
                      <SkeletonBlock className="h-4 w-56" />
                      <SkeletonBlock className="h-3.5 w-3/4" />
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <SkeletonBlock className="h-8 w-28 rounded-lg" />
                      <SkeletonBlock className="h-8 w-24 rounded-lg" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#0F2942]/30 bg-white p-10 text-center">
              <p className="text-sm font-semibold text-[#0F2942]">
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
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#0F2942]/25 bg-[#F1F5F9] px-3 py-1.5 text-xs font-semibold text-[#0F2942] hover:bg-[#DCEBF3]/30"
                >
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {paginatedGrievances.map((g) => {
                const draft = assignDrafts[g.grievance_id] || {
                  department_id: g.department_id,
                  assigned_officer: g.assigned_officer,
                  category_id: g.category_id,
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
                const isCardExpanded = Boolean(
                  expandedCardIds[g.grievance_id] || isGuardrailHighlighted
                );
                const railClass =
                  g.sensitive || g.status === "DISPUTED_REOPENED"
                    ? "bg-[#BE123C]"
                    : g.sla_breach_risk
                    ? "bg-[#B45309]"
                    : isResolved
                    ? "bg-[#0D7A5F]"
                    : "bg-[#0F2942]";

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

                    <div className="flex flex-col gap-3 border-b border-[#0F2942]/15 pb-3.5 sm:flex-row sm:flex-nowrap sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold tabular-nums text-[#0F2942]">
                            {g.grievance_id}
                          </span>
                          <StatusBadge status={g.status} />
                          <span className="rounded-md border border-[#DCEBF3] bg-[#DCEBF3]/30 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#0F2942]">
                            Priority {g.priority_score}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                              g.sla_breach_risk
                                ? "border-amber-300 bg-amber-50 text-[#B45309]"
                                : "border-[#0D7A5F]/30 bg-[#0D7A5F]/10 text-[#0D7A5F]"
                            }`}
                          >
                            <Clock className="h-3 w-3" />
                            {formatSlaAge(g.submission_date)} · SLA {g.sla_days}d
                          </span>
                          {duplicateCount > 1 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#94BCCF] bg-[#DCEBF3]/35 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#0F2942]">
                              <GitMerge className="h-3 w-3 text-[#0D7A5F]" />
                              {duplicateCount} in cluster
                            </span>
                          )}
                          {g.sensitive ? (
                            <StatusBadge status="SENSITIVE" icon={ShieldAlert} />
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-[#F5F8FA] px-2 py-0.5 text-xs font-semibold text-[#475569]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#475569]" />
                              Regular
                            </span>
                          )}
                          {g.identity_hiding && (
                            <StatusBadge status="IDENTITY HIDDEN" icon={Lock} />
                          )}
                          {Number(g.escalation_level) === 1 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-xs font-semibold text-[#B45309]">
                              L1 Escalated
                            </span>
                          )}
                          {Number(g.escalation_level) >= 2 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 font-mono text-xs font-semibold text-[#BE123C]">
                              L2 Nodal Escalation
                            </span>
                          )}
                          {g.human_overridden && (
                            <span
                              title={`Overridden via ${g.override_source || "Human Review"}`}
                              className="rounded-md border border-[#94BCCF] bg-[#DCEBF3]/30 px-2 py-0.5 font-mono text-xs font-semibold text-[#0F2942]"
                            >
                              Human Override ({(g.override_fields || []).join(", ") || "routed"})
                            </span>
                          )}
                        </div>

                        <div className="mt-2 text-xs text-[#0F2942]/75">
                          <span className="font-semibold text-[#0F2942]">
                            {g.category} — {g.subcategory}
                          </span>{" "}
                          · {g.department_name || g.department_id} ·{" "}
                          {g.broad_location_locality}, {g.broad_location_taluka}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <motion.button
                          whileTap={{ scale: 0.985 }}
                          type="button"
                          onClick={() => onOpenTrace(g.grievance_id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F2942]/20 bg-[#F1F5F9] px-3 py-1.5 text-xs font-semibold text-[#0F2942] transition-colors duration-150 hover:border-[#94BCCF] hover:bg-[#DCEBF3]/30"
                        >
                          <Activity className="h-3.5 w-3.5 text-[#0D7A5F]" />
                          Inspect Trace
                        </motion.button>
                        <button
                          type="button"
                          aria-expanded={isCardExpanded}
                          onClick={() =>
                            setExpandedCardIds((prev) => ({
                              ...prev,
                              [g.grievance_id]: !prev[g.grievance_id],
                            }))
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                            isCardExpanded
                              ? "border-[#0F2942] bg-[#0F2942] text-white"
                              : "border-[#0F2942]/25 bg-white text-[#0F2942] hover:bg-[#F1F5F9]"
                          }`}
                        >
                          {isCardExpanded ? (
                            <>
                              <ChevronUp className="h-3.5 w-3.5" />
                              Hide Details
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-3.5 w-3.5" />
                              Take Action
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {isCardExpanded && (
                    <div className="mt-4 grid gap-5 lg:grid-cols-12">
                      {/* Left: AI Evidence & Policy Gate */}
                      <div className="space-y-3 lg:col-span-7">
                        <div className="rounded-xl border border-[#0F2942]/15 bg-[#F1F5F9] p-3.5 text-xs text-[#0F2942]/85">
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#0F2942]/65">
                            <span>AI-generated summary — verify before final action</span>
                            <span>
                              Sentiment:{" "}
                              <span className="font-semibold text-[#0F2942]">
                                {g.sentiment}
                              </span>
                            </span>
                          </div>
                          <p className="leading-relaxed text-[#0F2942]">
                            {g.ai_summary}
                          </p>
                          <p className="mt-2.5 border-t border-[#0F2942]/15 pt-2.5 text-[#0F2942]/85">
                            <b className="text-[#0F2942]">Complaint:</b>{" "}
                            {g.complaint_text}
                          </p>
                          {(g.corrective_action_note || g.resolution_text) && (
                            <div className="mt-2.5 space-y-1 rounded-lg border border-[#0D7A5F]/35 bg-[#0D7A5F]/10 p-2.5 text-[#0D7A5F]">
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
                                <div className="text-[11px] text-[#0F2942]/80">
                                  {g.resolved_by ? `By ${g.resolved_by}` : ""}{" "}
                                  {g.work_order_ref ? `· Ref: ${g.work_order_ref}` : ""}
                                </div>
                              )}
                              {g.proof_photo_url && (
                                <div className="mt-1.5 flex items-center gap-2 rounded-md border border-[#0D7A5F]/25 bg-white p-1.5">
                                  <img
                                    src={g.proof_photo_url}
                                    alt="Officer after-work proof"
                                    className="h-10 w-10 rounded object-cover"
                                  />
                                  <span className="text-[11px] font-medium text-[#0F2942]">
                                    After-Work Proof Photo attached
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="rounded-xl border border-[#0F2942]/20 bg-white p-3.5 text-xs">
                          <div className="flex items-center justify-between font-semibold text-[#0F2942]">
                            <span className="flex items-center gap-1.5">
                              <ShieldCheck className="h-4 w-4 text-[#0D7A5F]" />
                              Policy Gate Reason
                            </span>
                            <span className="font-mono text-xs font-bold tabular-nums text-[#0F2942]">
                              {(conf * 100).toFixed(0)}% conf
                            </span>
                          </div>
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#0F2942]/15">
                            <motion.div
                              initial={{ scaleX: 0 }}
                              animate={{ scaleX: confRatio }}
                              transition={{ duration: 0.45, ease: EASE_SMOOTH }}
                              className={`h-full w-full origin-left rounded-full ${
                                conf >= 0.85 ? "bg-[#0D7A5F]" : "bg-[#B45309]"
                              }`}
                            />
                          </div>
                          <p className="mt-2 leading-relaxed text-[#0F2942]/75">
                            {g.policy_gate_reason}
                          </p>
                        </div>

                        {(g.retrieved_case_ids || []).length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#0F2942]/75">
                            <span className="font-semibold">RAG Precedents:</span>
                            {g.retrieved_case_ids.map((cid) => (
                              <button
                                key={cid}
                                type="button"
                                onClick={() => onOpenTrace(g.grievance_id)}
                                title="Inspect trace with retrieved precedent ID"
                                className="rounded-md border border-[#DCEBF3] bg-[#DCEBF3]/25 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[#0F2942] transition-colors duration-150 hover:bg-[#DCEBF3]/45"
                              >
                                {cid}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Right: Officer Controls & Routing */}
                      <div className="flex flex-col justify-between space-y-3.5 rounded-xl border border-[#0F2942]/15 bg-[#F1F5F9] p-4 text-xs lg:col-span-5">
                        <div className="space-y-2.5">
                          <div className="text-[11px] font-bold uppercase tracking-wide text-[#0F2942]/75">
                            Officer Controls
                          </div>
                          {isDeptScopedOfficer ? (
                            <div className="rounded-lg border border-[#0F2942]/20 bg-white px-2.5 py-2 text-xs font-semibold text-[#0F2942]">
                              Department: {scopedDepartmentName}
                            </div>
                          ) : (
                            <select
                              aria-label={`Assign department for ${g.grievance_id}`}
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
                              className="w-full rounded-lg border-[1.5px] border-[#0F2942]/45 bg-[#FFFFFF] px-2.5 py-2 text-xs text-[#0F2942] hover:border-[#0F2942]/70 focus:border-[#0D7A5F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCEBF3]/70"
                            >
                              {departments.map((d) => (
                                <option key={d.department_id} value={d.department_id}>
                                  {d.department_id} · {d.department_name}
                                </option>
                              ))}
                            </select>
                          )}
                          {categories && categories.length > 0 && (
                            <select
                              aria-label={`Correct category for ${g.grievance_id}`}
                              value={draft.category_id || g.category_id}
                              onChange={(e) =>
                                setAssignDrafts({
                                  ...assignDrafts,
                                  [g.grievance_id]: {
                                    ...draft,
                                    category_id: e.target.value,
                                  },
                                })
                              }
                              className="w-full rounded-lg border-[1.5px] border-[#0F2942]/45 bg-[#FFFFFF] px-2.5 py-2 text-xs text-[#0F2942] hover:border-[#0F2942]/70 focus:border-[#0D7A5F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCEBF3]/70"
                            >
                              {categories.map((c) => (
                                <option key={c.category_id} value={c.category_id}>
                                  {c.category_id} · {c.category}
                                  {c.sensitive ? " (Sensitive)" : ""}
                                </option>
                              ))}
                            </select>
                          )}
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <input
                              type="text"
                              aria-label={`Assigned officer for ${g.grievance_id}`}
                              placeholder="Assigned officer name"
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
                              className="flex-1 rounded-lg border-[1.5px] border-[#0F2942]/45 bg-[#FFFFFF] px-2.5 py-2 text-xs text-[#0F2942] hover:border-[#0F2942]/70 focus:border-[#0D7A5F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCEBF3]/70"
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

                        <div className="space-y-2 border-t border-[#0F2942]/15 pt-3">
                          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 pb-1">
                            <label
                              htmlFor={`action-note-${g.grievance_id}`}
                              className="block text-xs font-semibold text-[#0F2942]"
                            >
                              Corrective Action Taken (required to resolve)
                            </label>
                            <button
                              type="button"
                              disabled={draftingReplyId === g.grievance_id}
                              onClick={() => handleDraftReply(g.grievance_id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#94BCCF] bg-[#DCEBF3]/30 px-2.5 py-1.5 text-xs font-semibold text-[#0F2942] transition-colors hover:bg-[#DCEBF3]/50 disabled:opacity-60"
                            >
                              <Sparkles className="h-3 w-3 text-[#0D7A5F]" />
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
                                className="rounded-md border border-[#94BCCF] bg-[#DCEBF3]/25 px-2.5 py-1 text-[10px] font-semibold text-[#0F2942]"
                              >
                                {resolveDrafts[g.grievance_id].draftDisclaimer}
                              </motion.div>
                            )}
                          </AnimatePresence>
                          <textarea
                            id={`action-note-${g.grievance_id}`}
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
                            className="w-full rounded-lg border-[1.5px] border-[#0F2942]/45 bg-white px-2.5 py-1.5 text-xs text-[#0F2942] placeholder:text-[#0F2942]/45 focus:border-[#0D7A5F] focus:outline-none focus:ring-2 focus:ring-[#DCEBF3]/70"
                          />
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              aria-label={`Work-order reference for ${g.grievance_id}`}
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
                              className="w-full rounded-lg border-[1.5px] border-[#0F2942]/35 bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#0F2942] placeholder:text-[#0F2942]/45 focus:border-[#0D7A5F] focus:outline-none focus:ring-2 focus:ring-[#DCEBF3]/70"
                            />
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                aria-label={`After-work proof photo URL for ${g.grievance_id}`}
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
                                className="w-full rounded-lg border-[1.5px] border-[#0F2942]/35 bg-white px-2.5 py-1.5 text-[11px] text-[#0F2942] placeholder:text-[#0F2942]/45 focus:border-[#0D7A5F] focus:outline-none focus:ring-2 focus:ring-[#DCEBF3]/70"
                              />
                              <label
                                title="Upload proof photo (max 250 KB)"
                                className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-[#0F2942]/30 bg-white p-1.5 text-[#0F2942] hover:bg-[#DCEBF3]/30"
                              >
                                <Upload className="h-3.5 w-3.5" />
                                <input
                                  type="file"
                                  aria-label={`Upload proof photo for ${g.grievance_id}`}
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
                            <div className="flex items-center gap-2 rounded-lg border border-[#0D7A5F]/30 bg-white p-1.5">
                              <img
                                src={resolveDrafts[g.grievance_id].proof_photo_url}
                                alt="Proof preview"
                                className="h-10 w-10 rounded object-cover"
                              />
                              <span className="text-[11px] font-medium text-[#0D7A5F]">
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

                        <div className="grid grid-cols-1 gap-2 border-t border-[#0F2942]/15 pt-3 sm:grid-cols-2">
                          <DisplacementButton
                            type="button"
                            variant="secondary"
                            onClick={() => handleCreateWorkOrder(g.grievance_id)}
                          >
                            <Wrench className="h-3.5 w-3.5" /> Dispatch Work-Order
                          </DisplacementButton>
                          <DisplacementButton
                            type="button"
                            variant="secondary"
                            onClick={() =>
                              handleStatusChange(g.grievance_id, "IN_PROGRESS")
                            }
                          >
                            <Play className="h-3.5 w-3.5" /> Mark In-Progress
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
                          <DisplacementButton
                            type="button"
                            variant="secondary"
                            onClick={() =>
                              setExpandedTaskIds((prev) => ({
                                ...prev,
                                [g.grievance_id]: !prev[g.grievance_id],
                              }))
                            }
                          >
                            <GitMerge className="h-3.5 w-3.5" />
                            {expandedTaskIds[g.grievance_id]
                              ? "Hide Tasks & Timeline"
                              : "Tasks & Timeline"}
                          </DisplacementButton>
                          {g.sensitive && (
                            <DisplacementButton
                              type="button"
                              variant="dangerOutline"
                              className="sm:col-span-2"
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
                        {expandedTaskIds[g.grievance_id] && (
                          <div className="mt-4 space-y-4 border-t border-[#E2E8EE] pt-4">
                            <LinkedTasksCard
                              grievanceId={g.grievance_id}
                              sourceText={g.raw_text || g.summary || ""}
                              canEdit
                              refreshSignal={clockRefreshSignal}
                            />
                            <FieldVerificationCard grievanceId={g.grievance_id} />
                          </div>
                        )}
                      </div>
                    </div>
                    )}
                  </article>
                );
              })}

              {totalQueuePages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8EE] bg-white px-4 py-3 text-xs">
                  <span className="font-mono text-[#475569] tabular-nums">
                    Page {safeQueuePage} of {totalQueuePages} · {filtered.length} ticket
                    {filtered.length === 1 ? "" : "s"}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safeQueuePage <= 1}
                      onClick={() => {
                        setQueuePage((p) => Math.max(1, p - 1));
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#102B43] transition-colors hover:bg-[#F5F8FA] disabled:opacity-45"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safeQueuePage >= totalQueuePages}
                      onClick={() => {
                        setQueuePage((p) => Math.min(totalQueuePages, p + 1));
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#102B43] transition-colors hover:bg-[#F5F8FA] disabled:opacity-45"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      )}
    </div>
  );
}
