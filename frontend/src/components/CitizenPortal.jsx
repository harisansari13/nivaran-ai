import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  FileSearch,
  Lock,
  Mic,
  MicOff,
  PanelLeftOpen,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  X,
} from "lucide-react";
import { api } from "../api";
import { IS_DEMO_MODE } from "../config";
import CitizenSidebar from "./CitizenSidebar";
import {
  drainOfflineOutbox,
  enqueueOfflineSubmission,
  generateIdempotencyKey,
  listOfflineSubmissions,
} from "../utils/offlineOutbox";
import {
  DISCLOSURE_VARIANTS,
  EASE_SNAP,
  EASE_SMOOTH,
  MODAL_PANEL_VARIANTS,
  SPRING_GENTLE,
  SPRING_POP,
  SPRING_SNAPPY,
  STAGGER_CONTAINER,
  STAGGER_ITEM,
} from "../lib/motion";
import VelourBolster from "./VelourBolster";
import LinkedTasksCard from "./LinkedTasksCard";
import {
  DisplacementButton,
  KineticLoader,
  StatusBadge,
} from "./ui/Primitives";

const TALUKAS = [
  "Nanded",
  "Ardhapur",
  "Mudkhed",
  "Bhokar",
  "Umri",
  "Loha",
  "Kandhar",
  "Mukhed",
  "Degloor",
  "Biloli",
  "Dharmabad",
  "Naigaon",
  "Hadgaon",
  "Himayatnagar",
  "Kinwat",
  "Mahoor",
];

const civicInputClass =
  "w-full rounded-lg border-[1.5px] border-[#0F2942]/45 bg-[#FFFFFF] px-3 py-2 text-xs text-[#0F2942] placeholder:text-[#0F2942]/45 hover:border-[#0F2942]/70 focus:border-[#0D7A5F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCEBF3]/70";

const RECENT_TICKETS_STORAGE_KEY = "nivaran_recent_tickets_v1";
const DRAFT_STORAGE_KEY = "nivaran_draft_v1";

function loadSavedDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed.text === "string" && parsed.text.trim().length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function loadRecentTickets() {
  try {
    const raw = localStorage.getItem(RECENT_TICKETS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t) => t && typeof t.grievance_id === "string" && t.grievance_id.trim())
      .map((t) => ({
        ...t,
        createdAt: t.createdAt || t.saved_at || new Date().toISOString(),
      }))
      .slice(0, 50);
  } catch {
    return [];
  }
}

function saveRecentTickets(items) {
  try {
    localStorage.setItem(RECENT_TICKETS_STORAGE_KEY, JSON.stringify(items.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

function getAsyncLifecyclePill(lifecycleState) {
  const lc = (lifecycleState || "QUEUED").toUpperCase();
  if (lc === "QUEUED" || lc === "RECEIVED") {
    return {
      label: "Queued",
      isProcessing: true,
      style: "border-[#94BCCF] bg-[#DCEBF3]/40 text-[#0F2942]",
    };
  }
  if (lc === "PROCESSING" || lc === "FAILED_RETRYING") {
    return {
      label: "Analyzing",
      isProcessing: true,
      style: "border-[#94BCCF] bg-[#DCEBF3]/40 text-[#0F2942]",
    };
  }
  if (lc === "PROPOSED_RESOLUTION" || lc === "AUTO_RESOLVED") {
    return {
      label: "AI Proposed Resolution — Awaiting Verification",
      isProcessing: false,
      style: "border-[#0D7A5F]/40 bg-[#0D7A5F]/10 text-[#0D7A5F]",
    };
  }
  if (lc === "VERIFIED_RESOLVED") {
    return {
      label: "Citizen Verified Closed",
      isProcessing: false,
      style: "border-[#0D7A5F] bg-[#0D7A5F] text-white",
    };
  }
  if (lc === "DEAD_LETTER") {
    return {
      label: "Manual Escalation",
      isProcessing: false,
      style: "border-rose-300 bg-rose-50 text-[#BE123C]",
    };
  }
  return {
    label: "Assigned / Under Review",
    isProcessing: false,
    style: "border-[#0D7A5F]/40 bg-[#0D7A5F]/10 text-[#0D7A5F]",
  };
}

const TIME_WARP_CHIPS = [
  { label: "Live 0h", hours: 0 },
  { label: "24h", hours: 24 },
  { label: "48h", hours: 48 },
  { label: "96h", hours: 96 },
];

const HOW_IT_WORKS_STEPS = [
  {
    step: "1",
    title: "Describe your issue",
    desc: "Write or speak in Marathi, Hindi, or English.",
  },
  {
    step: "2",
    title: "Review your summary",
    desc: "Check the category and location before submitting.",
  },
  {
    step: "3",
    title: "Routed to department",
    desc: "Sent to the right Nanded district office automatically.",
  },
  {
    step: "4",
    title: "Track & resolve",
    desc: "Follow live progress or reopen if unresolved.",
  },
];

const MAX_COMPLAINT_LENGTH = 4000;

const LANGUAGE_OPTIONS = [
  { id: "auto", label: "Auto" },
  { id: "mr", label: "मराठी" },
  { id: "hi", label: "हिन्दी" },
  { id: "en", label: "EN" },
];

const LANGUAGE_PLACEHOLDERS = {
  auto: "Describe your issue in Marathi, Hindi, or English (e.g., 'वजिराबाद, नांदेड येथे ३ दिवसांपासून पाणी पुरवठा बंद आहे')...",
  mr: "तुमची तक्रार मराठीत लिहा किंवा बोला (उदा. 'वजिराबाद, नांदेड येथे ३ दिवसांपासून पाणी पुरवठा बंद आहे')...",
  hi: "अपनी शिकायत हिंदी में लिखें या बोलें (उदा. 'शिवाजी नगर, नांदेड में 3 दिनों से पानी की सप्लाई बंद है')...",
  en: "Describe your issue in English (e.g., 'Streetlight not working near Cidco, Nanded since 4 days')...",
};

function redactPersonalInfo(text) {
  if (!text) return "";
  return text
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[EMAIL_REDACTED]")
    .replace(/(\+91[-\s]?)?\b[6-9]\d{9}\b/g, "[PHONE_REDACTED]")
    .replace(/\b\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/g, "[ID_REDACTED]");
}

const cardClass =
  "rounded-2xl border border-[#0F2942]/20 bg-white p-6 lg:p-7 shadow-[0_1px_2px_rgba(15,41,66,0.04),0_12px_28px_-14px_rgba(15,41,66,0.12)]";

export default function CitizenPortal({
  categories,
  onSubmitted,
  onOpenTrace,
  activeView = "complaint",
  onNavigateView,
  initialTrackId = "",
  onClearInitialTrackId,
}) {
  const [language, setLanguage] = useState("auto");
  const [complaintText, setComplaintText] = useState("");
  const [simulatedHoursAgo, setSimulatedHoursAgo] = useState(0);
  const [showDemoControls, setShowDemoControls] = useState(false);
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [hideIdentity, setHideIdentity] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);

  const [extracting, setExtracting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [draftResult, setDraftResult] = useState(null);
  const [confirmedCatId, setConfirmedCatId] = useState("");
  const [confirmedTaluka, setConfirmedTaluka] = useState("Nanded");
  const [confirmedLocality, setConfirmedLocality] = useState("");
  const [confirmedUrgency, setConfirmedUrgency] = useState("Medium");
  const [confirmedLang, setConfirmedLang] = useState("auto");
  const [confirmedSummary, setConfirmedSummary] = useState("");

  const [submittedResult, setSubmittedResult] = useState(null);
  const [draftIdempotencyKey, setDraftIdempotencyKey] = useState("");
  const [pollingTicketId, setPollingTicketId] = useState("");
  const [pollingTimedOut, setPollingTimedOut] = useState(false);

  const [trackId, setTrackId] = useState("");
  const [trackedGrievance, setTrackedGrievance] = useState(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [showDisputeBox, setShowDisputeBox] = useState(false);
  const [disputeError, setDisputeError] = useState("");
  const [disputing, setDisputing] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState("");
  const [verifyingOutcome, setVerifyingOutcome] = useState(false);
  const [trackMsg, setTrackMsg] = useState("");
  const [recentTickets, setRecentTickets] = useState(() => loadRecentTickets());
  const [copiedId, setCopiedId] = useState("");
  const [showInlineTrack, setShowInlineTrack] = useState(false);
  const [savedDraftPrompt, setSavedDraftPrompt] = useState(() => loadSavedDraft());
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [beforePhotoFile, setBeforePhotoFile] = useState(null);
  const [beforePhotoPreview, setBeforePhotoPreview] = useState("");
  const composerRef = useRef(null);
  const photoInputRef = useRef(null);

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 84), 260)}px`;
  }, [complaintText]);

  const handleBeforePhotoChange = (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("Photo must be 5 MB or smaller.");
      return;
    }
    setBeforePhotoFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setBeforePhotoPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const clearBeforePhoto = () => {
    setBeforePhotoFile(null);
    setBeforePhotoPreview("");
    if (photoInputRef.current) photoInputRef.current.value = "";
  };

  const handleNewComplaintWorkspace = () => {
    setDraftResult(null);
    setSubmittedResult(null);
    setShowInlineTrack(false);
    setTrackedGrievance(null);
    setTrackMsg("");
    setError("");
    setPollingTicketId("");
    setTimeout(() => composerRef.current?.focus(), 60);
  };

  useEffect(() => {
    const clean = (initialTrackId || "").trim().toUpperCase();
    if (!clean || activeView !== "complaint") return;
    setDraftResult(null);
    setSubmittedResult(null);
    handleTrackFromRecent(clean);
    onClearInitialTrackId?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTrackId, activeView]);

  // Extension 05: Auto-save unfinished draft in localStorage
  useEffect(() => {
    if (submittedResult) return;
    if (!complaintText.trim()) return;
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          text: complaintText,
          language,
          hideIdentity,
          savedAt: new Date().toISOString(),
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [complaintText, language, hideIdentity, submittedResult]);

  const handleResumeDraft = () => {
    if (!savedDraftPrompt) return;
    setComplaintText(savedDraftPrompt.text || "");
    if (savedDraftPrompt.language) setLanguage(savedDraftPrompt.language);
    setHideIdentity(Boolean(savedDraftPrompt.hideIdentity));
    setSavedDraftPrompt(null);
  };

  const handleDiscardDraft = () => {
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setSavedDraftPrompt(null);
  };
  const copyTimerRef = useRef(null);
  const trackSectionRef = useRef(null);
  const [activeDemoPreset, setActiveDemoPreset] = useState(null);
  const [presetBaseText, setPresetBaseText] = useState("");
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );
  const [offlineOutbox, setOfflineOutbox] = useState([]);
  const [syncingOutbox, setSyncingOutbox] = useState(false);
  const [offlineBannerMsg, setOfflineBannerMsg] = useState("");

  const refreshOutbox = async () => {
    try {
      const items = await listOfflineSubmissions();
      setOfflineOutbox(items);
      return items;
    } catch {
      return [];
    }
  };

  const handleDrainOutbox = async () => {
    if (syncingOutbox) return;
    if (simulateOffline) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    setSyncingOutbox(true);
    try {
      const { synced, remaining } = await drainOfflineOutbox((payload, key) =>
        api.submitGrievance(payload, key)
      );
      await refreshOutbox();
      if (synced.length > 0) {
        const last = synced[synced.length - 1].result;
        const lastId = last?.ticket_id || last?.grievance_id || last?.grievance?.grievance_id;
        if (lastId) {
          recordRecentTicket(
            lastId,
            last?.grievance?.category || "Synced Grievance",
            last?.status || "QUEUED"
          );
          setTrackId(lastId);
        }
        setOfflineBannerMsg(
          `Synced ${synced.length} offline grievance${synced.length > 1 ? "s" : ""} automatically.`
        );
        onSubmitted?.();
      } else if (remaining === 0) {
        setOfflineBannerMsg("");
      }
    } finally {
      setSyncingOutbox(false);
    }
  };

  useEffect(() => {
    refreshOutbox().then((items) => {
      if (items.length > 0 && (typeof navigator === "undefined" || navigator.onLine)) {
        handleDrainOutbox();
      }
    });
    const onOnline = () => {
      setIsOnline(true);
      handleDrainOutbox();
    };
    const onOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const recordRecentTicket = (grievanceId, categoryLabel, statusLabel, extra = {}) => {
    if (!grievanceId) return;
    const nowIso = new Date().toISOString();
    setRecentTickets((prev) => {
      const nextEntry = {
        grievance_id: grievanceId,
        category: categoryLabel || "Civic Grievance",
        summary: extra.summary || categoryLabel || "Civic Grievance",
        taluka: extra.taluka || "Nanded",
        status: statusLabel || "QUEUED",
        saved_at: nowIso,
        createdAt: nowIso,
      };
      const updated = [
        nextEntry,
        ...prev.filter((item) => item.grievance_id !== grievanceId),
      ].slice(0, 50);
      saveRecentTickets(updated);
      return updated;
    });
  };

  const syncRecentTicketStatus = (grievanceId, categoryLabel, statusLabel) => {
    if (!grievanceId) return;
    setRecentTickets((prev) => {
      const exists = prev.some((item) => item.grievance_id === grievanceId);
      if (!exists) return prev;
      const updated = prev.map((item) =>
        item.grievance_id === grievanceId
          ? {
              ...item,
              category: categoryLabel || item.category,
              status: statusLabel || item.status,
            }
          : item
      );
      saveRecentTickets(updated);
      return updated;
    });
  };

  const handleCopyTicketId = async (ticketId) => {
    if (!ticketId) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(ticketId);
      } else {
        const tmp = document.createElement("textarea");
        tmp.value = ticketId;
        tmp.setAttribute("readonly", "");
        tmp.style.position = "absolute";
        tmp.style.left = "-9999px";
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand("copy");
        document.body.removeChild(tmp);
      }
    } catch {
      // Ignore clipboard failures and still show confirmation if copied or fallback
    }
    setCopiedId(ticketId);
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId("");
    }, 1800);
  };

  const speechSupported =
    typeof window !== "undefined" &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => {
    if (!pollingTicketId) return undefined;
    let cancelled = false;
    let attempts = 0;
    const MAX_POLLS = 30;

    const pollOnce = async () => {
      if (cancelled) return;
      attempts += 1;
      try {
        const statusData = await api.getGrievanceStatus(pollingTicketId);
        if (cancelled) return;

        setSubmittedResult((prev) => ({
          ...(prev || {}),
          ticket_id: statusData.ticket_id,
          status: statusData.status,
          lifecycle_state: statusData.lifecycle_state,
          is_terminal: Boolean(statusData.is_terminal),
          langfuse_trace_url: statusData.langfuse_trace_url || prev?.langfuse_trace_url,
          work_order_id: statusData.work_order_id || prev?.work_order_id,
          work_orders: statusData.work_orders || prev?.work_orders || [],
          grievance: statusData.grievance || prev?.grievance,
        }));

        if (statusData.grievance) {
          setTrackedGrievance(statusData.grievance);
          syncRecentTicketStatus(
            statusData.grievance.grievance_id || statusData.ticket_id,
            statusData.grievance.category,
            statusData.grievance.status || statusData.lifecycle_state
          );
        } else if (statusData.ticket_id && statusData.lifecycle_state) {
          syncRecentTicketStatus(
            statusData.ticket_id,
            undefined,
            statusData.lifecycle_state
          );
        }

        if (statusData.is_terminal) {
          setPollingTicketId("");
          setPollingTimedOut(false);
          onSubmitted?.();
          return;
        }
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || "Failed to poll live grievance status.");
        }
      }

      if (attempts >= MAX_POLLS && !cancelled) {
        setPollingTicketId("");
        setPollingTimedOut(true);
      }
    };

    const timer = window.setInterval(pollOnce, 2000);
    pollOnce();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pollingTicketId, onSubmitted]);

  const isRoutingInProgress = Boolean(
    submitting || pollingTicketId || (submittedResult && !submittedResult.is_terminal)
  );
  const trackedStatusUpper = (trackedGrievance?.status || "").toUpperCase();
  const isTrackedTerminal = Boolean(
    trackedGrievance &&
      !["QUEUED", "RECEIVED", "PROCESSING", "FAILED_RETRYING"].includes(trackedStatusUpper)
  );
  const isRoutedDone = Boolean(
    (submittedResult && submittedResult.is_terminal) || isTrackedTerminal
  );

  const howItWorksStates = [
    complaintText.trim().length > 0 || Boolean(draftResult || submittedResult || trackedGrievance)
      ? "done"
      : "active",
    submitting || submittedResult || trackedGrievance
      ? "done"
      : extracting || draftResult
      ? "active"
      : "pending",
    isRoutedDone ? "done" : isRoutingInProgress ? "active" : "pending",
    ["RESOLVED", "PROPOSED_RESOLUTION", "AUTO_RESOLVED", "VERIFIED_RESOLVED"].includes(
      trackedStatusUpper
    )
      ? "done"
      : submittedResult?.grievance?.grievance_id || trackedGrievance?.grievance_id
      ? "active"
      : "pending",
  ];

  const resolveVoiceLang = () => {
    if (language === "mr") return "mr-IN";
    if (language === "hi") return "hi-IN";
    if (language === "en") return "en-IN";
    const browserLang = (typeof navigator !== "undefined" ? navigator.language : "") || "";
    if (browserLang.toLowerCase().startsWith("hi")) return "hi-IN";
    if (browserLang.toLowerCase().startsWith("en")) return "en-IN";
    return "mr-IN";
  };

  const toggleVoiceInput = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError(
        "Voice input requires Chrome or Edge (Web Speech API unsupported here). Please type your complaint."
      );
      return;
    }

    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    recognition.lang = resolveVoiceLang();
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    setListening(true);
    setError("");
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setComplaintText((prev) =>
        (prev ? `${prev} ${transcript}` : transcript).slice(0, MAX_COMPLAINT_LENGTH)
      );
      setListening(false);
    };
    recognition.onerror = () => {
      setListening(false);
      setError("Voice capture did not complete. Please try again or type text.");
    };
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  const handleClearComplaint = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
    }
    setComplaintText("");
    setActiveDemoPreset(null);
    setPresetBaseText("");
    setDraftResult(null);
    setSubmittedResult(null);
    setError("");
  };

  const handleExtract = async (
    customText = null,
    customLang = null,
    simHours = null
  ) => {
    if (extracting) return;
    const textToUse = customText ?? complaintText;
    const langToUse = customLang ?? language;
    if (!textToUse.trim()) {
      setError("Please enter or speak a grievance first.");
      return;
    }
    setError("");
    setSubmittedResult(null);
    setExtracting(true);
    if (simHours !== null) setSimulatedHoursAgo(simHours);

    try {
      const data = await api.extractDraft({
        complaint_text: textToUse,
        original_language: langToUse,
      });
      setDraftResult(data);
      if (data?.policy_preview?.sensitive || data?.policy_preview?.identity_hiding) {
        setHideIdentity(true);
      }
      const newKey =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      setDraftIdempotencyKey(newKey);
      setConfirmedCatId(data.draft.suggested_category_id);
      setConfirmedTaluka(data.draft.broad_location_taluka);
      setConfirmedLocality(data.draft.broad_location_locality);
      setConfirmedUrgency(data.draft.urgency);
      setConfirmedLang(data.draft.original_language || langToUse || "auto");
      setConfirmedSummary(data.draft.ai_summary);
    } catch (err) {
      setError(
        err?.message ||
          "Unable to analyze your complaint right now. Please check the backend connection and try again."
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleConfirmSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError("");
    setPollingTimedOut(false);
    const finalText = hideIdentity ? redactPersonalInfo(complaintText) : complaintText;
    const finalSummary = hideIdentity ? redactPersonalInfo(confirmedSummary) : confirmedSummary;
    const idemKey = draftIdempotencyKey || generateIdempotencyKey();
    const submissionPayload = {
      complaint_text: finalText,
      original_language: confirmedLang || language,
      confirmed_category_id: confirmedCatId,
      confirmed_taluka: confirmedTaluka,
      confirmed_locality: confirmedLocality,
      confirmed_urgency: confirmedUrgency,
      confirmed_summary: finalSummary,
      simulated_hours_ago: IS_DEMO_MODE ? Number(simulatedHoursAgo) || 0 : 0,
      ai_predicted_category: draftResult?.draft?.suggested_category_id || null,
      ai_predicted_department: draftResult?.draft?.responsible_department_id || null,
      ai_predicted_priority: draftResult?.draft?.urgency || null,
      detected_language: draftResult?.draft?.original_language || null,
      idempotency_key: idemKey,
    };

    const queueOfflineFallback = async () => {
      await enqueueOfflineSubmission(
        submissionPayload,
        idemKey,
        (finalSummary || finalText).slice(0, 90)
      );
      await refreshOutbox();
      setDraftResult(null);
      setDraftIdempotencyKey("");
      setOfflineBannerMsg(
        "Saved Offline — Will Auto-Sync automatically as soon as connectivity returns."
      );
    };

    try {
      if (simulateOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        await queueOfflineFallback();
        return;
      }

      const data = await api.submitGrievance(submissionPayload, idemKey);

      // Handle both async HTTP 202 Accepted ({ ticket_id, status: "QUEUED", poll_url })
      // and legacy sync 200 payload cleanly.
      const ticketId = data.ticket_id || data.grievance_id || data.grievance?.grievance_id;
      const initialGrievance = data.grievance || {
        grievance_id: ticketId,
        status: data.status || "QUEUED",
        ai_summary: confirmedSummary || complaintText,
        priority_score: 5.0,
        department_name: "Queued for AI Routing",
        sla_breach_risk: false,
        sla_days: draftResult?.policy_preview?.sla_days || 7,
      };

      setSubmittedResult({
        ...data,
        ticket_id: ticketId,
        lifecycle_state: data.lifecycle_state || data.status || "QUEUED",
        is_terminal: Boolean(data.grievance && !data.poll_url),
        grievance: initialGrievance,
      });
      setDraftResult(null);
      setDraftIdempotencyKey("");
      setTrackId(ticketId);
      setTrackedGrievance(initialGrievance);
      const selectedCategoryObj = categories.find(
        (c) => c.category_id === confirmedCatId
      );
      recordRecentTicket(
        ticketId,
        selectedCategoryObj?.category || initialGrievance.category || "Civic Grievance",
        initialGrievance.status || data.status || "QUEUED",
        {
          summary: confirmedSummary || complaintText.slice(0, 90),
          taluka: confirmedTaluka || "Nanded",
        }
      );

      if (beforePhotoFile && ticketId) {
        api.uploadMedia(beforePhotoFile, ticketId, "before").catch(() => {});
        clearBeforePhoto();
      }

      if (data.poll_url && ticketId) {
        setPollingTicketId(ticketId);
      } else {
        onSubmitted?.();
      }
    } catch (err) {
      const msg = String(err?.message || "");
      const isNetworkIssue =
        !err?.status &&
        (/failed to fetch|networkerror|load failed|network|offline/i.test(msg) ||
          (typeof navigator !== "undefined" && !navigator.onLine));
      if (isNetworkIssue) {
        try {
          await queueOfflineFallback();
          return;
        } catch {
          // Fall through to normal error message if IndexedDB also fails
        }
      }
      setError(
        err?.message ||
          "Unable to submit your complaint right now. Please check the backend connection and try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const applyDemoPreset = (preset) => {
    setSubmittedResult(null);
    setActiveDemoPreset(preset);
    if (preset === "routine") {
      const txt =
        "Streetlight not working in Cidco, Nanded since 4 days; pedestrians face darkness at night.";
      setLanguage("en");
      setHideIdentity(false);
      setComplaintText(txt);
      setPresetBaseText(txt);
      setSimulatedHoursAgo(0);
      handleExtract(txt, "en", 0);
    } else if (preset === "sensitive") {
      const txt =
        "Confidential: Facing repeated domestic violence and threats near Vazirabad, Nanded. My phone is 9823009911, please hide my identity and assign a protection officer.";
      setLanguage("en");
      setHideIdentity(true);
      setComplaintText(txt);
      setPresetBaseText(txt);
      setSimulatedHoursAgo(0);
      handleExtract(txt, "en", 0);
    } else if (preset === "sla_dup") {
      const txt =
        "Degloor Bus Stand पासून मुख्य रस्त्यावर मोठे खड्डे पडले आहेत, शाळेच्या बसेस अडकतात आणि अपघात होत आहेत.";
      setLanguage("mr");
      setHideIdentity(false);
      setComplaintText(txt);
      setPresetBaseText(txt);
      setSimulatedHoursAgo(192);
      handleExtract(txt, "mr", 192);
    }
  };

  const lookupTicketById = async (targetId) => {
    const cleanId = (targetId || "").trim();
    if (!cleanId) return;
    setTrackId(cleanId);
    setTrackMsg("");
    setDisputeError("");
    setShowDisputeBox(false);
    try {
      const data = await api.getGrievance(cleanId);
      setTrackedGrievance(data.grievance);
      if (data.grievance) {
        syncRecentTicketStatus(
          data.grievance.grievance_id,
          data.grievance.category,
          data.grievance.status
        );
      }
    } catch (err) {
      setTrackedGrievance(null);
      setTrackMsg(err.message);
    }
  };

  const handleTrackLookup = async (e) => {
    e.preventDefault();
    await lookupTicketById(trackId);
  };

  const handleTrackFromRecent = async (ticketId) => {
    setShowInlineTrack(true);
    await lookupTicketById(ticketId);
    if (onNavigateView) onNavigateView("track");
    setTimeout(() => {
      trackSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  const handleRaiseDispute = async (e) => {
    if (e) e.preventDefault();
    if (!trackedGrievance || disputing) return;
    const trimmedReason = disputeReason.trim();
    if (trimmedReason.length < 5) {
      setDisputeError("Please enter at least 5 characters explaining why you want to reopen.");
      return;
    }
    setDisputeError("");
    setTrackMsg("");
    setDisputing(true);
    try {
      const data = await api.disputeGrievance(trackedGrievance.grievance_id, {
        reason: trimmedReason,
        citizen_label: "Citizen",
      });
      setTrackedGrievance(data.grievance);
      if (data.grievance) {
        syncRecentTicketStatus(
          data.grievance.grievance_id,
          data.grievance.category,
          data.grievance.status
        );
      }
      setDisputeReason("");
      setShowDisputeBox(false);
      setTrackMsg(
        `Dispute logged (DISPUTED_REOPENED). Escalation work-order ${data.escalation_work_order.work_order_id} dispatched.`
      );
      onSubmitted?.();
    } catch (err) {
      setDisputeError(err.message || "Unable to submit dispute right now.");
    } finally {
      setDisputing(false);
    }
  };

  const handleVerifyOutcome = async (verified) => {
    if (!trackedGrievance || verifyingOutcome) return;
    setVerifyingOutcome(true);
    setTrackMsg("");
    setDisputeError("");
    try {
      const res = await api.verifyOutcome(trackedGrievance.grievance_id, {
        verified,
        feedback: verifyFeedback.trim() || undefined,
      });
      setTrackedGrievance(res.grievance);
      if (res.grievance) {
        syncRecentTicketStatus(
          res.grievance.grievance_id,
          res.grievance.category,
          res.grievance.status
        );
      }
      setVerifyFeedback("");
      setTrackMsg(
        verified
          ? `Outcome confirmed closed by citizen (${res.grievance.grievance_id}).`
          : `Reopened and escalated (${res.escalation_work_order?.work_order_id || "DISPUTED_REOPENED"}).`
      );
      onSubmitted?.();
    } catch (err) {
      setTrackMsg(err.message || "Unable to record outcome verification right now.");
    } finally {
      setVerifyingOutcome(false);
    }
  };

  useEffect(() => {
    if (!draftResult || submitting) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setDraftResult(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [draftResult, submitting]);

  const selectedCategoryMeta =
    categories.find((c) => c.category_id === confirmedCatId) || null;

  const isCategorySensitive = Boolean(
    selectedCategoryMeta?.sensitive ||
      selectedCategoryMeta?.identity_hiding ||
      draftResult?.policy_preview?.sensitive ||
      draftResult?.policy_preview?.identity_hiding
  );

  const isSensitiveDraft = Boolean(hideIdentity || isCategorySensitive);

  const isFreshComposer =
    activeView === "complaint" && !draftResult && !submittedResult && !showInlineTrack;

  return (
    <div className={activeView === "complaint" ? "flex items-start gap-5" : "space-y-6"}>
      {activeView === "complaint" && (
        <CitizenSidebar
          isOpen={sidebarOpen}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onCollapseDesktop={() => setSidebarOpen(false)}
          onNewComplaint={handleNewComplaintWorkspace}
          recentTickets={recentTickets}
          offlineOutbox={offlineOutbox}
          activeTicketId={showInlineTrack ? trackId : submittedResult?.ticket_id || ""}
          onSelectTicket={(gid) => {
            setDraftResult(null);
            setSubmittedResult(null);
            handleTrackFromRecent(gid);
          }}
          hasDraft={Boolean(savedDraftPrompt || (complaintText.trim() && !submittedResult))}
        />
      )}

      <div className="min-w-0 flex-1 space-y-5">
      {/* Slim Top Workspace Header */}
      <motion.div
        key={`heading-${activeView}`}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: EASE_SMOOTH }}
        className={`mx-auto flex flex-wrap items-center justify-between gap-3 ${
          activeView === "track" ? "max-w-[760px]" : "max-w-3xl"
        }`}
      >
        <div className="flex items-center gap-2.5">
          {activeView === "complaint" && (
            <>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                aria-label="Open complaints history"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8EE] bg-white text-[#0F2942] transition-colors hover:bg-[#F5F8FA] lg:hidden"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
              {!sidebarOpen && (
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  aria-label="Expand complaints sidebar"
                  className="hidden h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8EE] bg-white text-[#0F2942] transition-colors hover:bg-[#F5F8FA] lg:inline-flex"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
              )}
            </>
          )}
          <div>
            <h2
              className={
                activeView === "complaint"
                  ? "font-display text-sm font-bold text-[#0F2942]"
                  : "font-display text-2xl font-extrabold tracking-[-0.02em] text-[#0F2942] sm:text-3xl"
              }
            >
              {activeView === "track"
                ? "Track Grievance Status"
                : activeView === "how"
                ? "How It Works"
                : showInlineTrack
                ? "Grievance Details"
                : draftResult
                ? "Review & Confirm"
                : "New Complaint"}
            </h2>
            {activeView !== "complaint" && (
              <p className="mt-1 text-sm text-[#0F2942]/70">
                {activeView === "track"
                  ? "Enter your GRV reference ID to check live progress, SLA timelines, or reopen an issue."
                  : "A transparent, 4-step official redressal workflow for Nanded District."}
              </p>
            )}
          </div>
        </div>

        {activeView === "complaint" && (
        <div
          role="group"
          aria-label="Complaint Language"
          className="relative inline-flex items-center gap-1 rounded-full border border-[#E2E8EE] bg-[#F1F5F9] p-1"
        >
          {LANGUAGE_OPTIONS.map((opt) => {
            const active = language === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setLanguage(opt.id)}
                className={`relative z-10 rounded-full px-3 py-1 text-xs font-semibold transition-colors duration-150 ${
                  active
                    ? "text-white"
                    : "text-[#0F2942] hover:bg-[#DCEBF3]/45"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="citizen-lang-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 -z-10 rounded-full bg-[#0F2942] shadow-2xs"
                  />
                )}
                {opt.label}
              </button>
            );
          })}
        </div>
        )}
      </motion.div>

      {/* Extension 05: Unfinished Draft Resume Banner */}
      {activeView === "complaint" && savedDraftPrompt && !complaintText.trim() && (
        <div
          role="status"
          className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 rounded-xl border border-[#9ED3DC] bg-[#9ED3DC]/30 px-4 py-3 text-xs font-medium text-[#102B43]"
        >
          <span>
            <strong>Unfinished Draft Saved</strong> — Resume where you left off without retyping.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResumeDraft}
              className="rounded-md bg-[#102B43] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#163A59]"
            >
              Resume Draft
            </button>
            <button
              type="button"
              onClick={handleDiscardDraft}
              className="rounded-md border border-[#E2E8EE] bg-white px-3 py-1 text-[11px] font-semibold text-[#667786] hover:bg-[#F5F8FA]"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {/* Balanced Main Workspace Container */}
      <AnimatePresence initial={false}>
        {(!isOnline || offlineOutbox.length > 0 || offlineBannerMsg) && (
          <motion.div
            key="offline-outbox-banner"
            variants={DISCLOSURE_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            role="status"
            className={`mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
              !isOnline || offlineOutbox.length > 0
                ? "border-amber-300 bg-amber-50 text-[#92400E]"
                : "border-[#0D7A5F]/35 bg-[#ECFDF5] text-[#0D7A5F]"
            }`}
          >
            <div className="flex items-center gap-2">
              {!isOnline || offlineOutbox.length > 0 ? (
                <WifiOff className="h-4 w-4 shrink-0" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              )}
              <span>
                {!isOnline
                  ? `Offline Mode — ${offlineOutbox.length} queued locally. New submissions are Saved Offline — Will Auto-Sync.`
                  : offlineOutbox.length > 0
                  ? `${offlineOutbox.length} grievance${offlineOutbox.length > 1 ? "s" : ""} Saved Offline — Will Auto-Sync.`
                  : offlineBannerMsg}
              </span>
            </div>
            {offlineOutbox.length > 0 && isOnline && (
              <button
                type="button"
                disabled={syncingOutbox}
                onClick={handleDrainOutbox}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1 text-[11px] font-bold text-[#92400E] hover:bg-amber-100 disabled:opacity-60"
              >
                <RefreshCw className={`h-3 w-3 ${syncingOutbox ? "animate-spin" : ""}`} />
                {syncingOutbox ? "Syncing..." : "Sync Now"}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mx-auto max-w-3xl">
        {/* Section 1: Instant Complaint (ChatGPT-style Centered Civic Composer) */}
        <motion.div
          variants={STAGGER_CONTAINER}
          initial="hidden"
          animate="visible"
          className={activeView === "complaint" ? "flex flex-col gap-5" : "hidden"}
        >
          {/* Conversational citizen prompt bubble when reviewing/submitted */}
          {(draftResult || submittedResult) && !showInlineTrack && complaintText.trim() && (
            <div className="ml-auto max-w-xl rounded-2xl rounded-tr-sm border border-[#0F2942]/15 bg-[#0F2942] px-4 py-3 text-sm leading-relaxed text-white shadow-sm">
              {complaintText}
            </div>
          )}

          <motion.section
            variants={STAGGER_ITEM}
            className={
              isFreshComposer
                ? "flex min-h-[calc(100vh-14.5rem)] flex-col items-center justify-center py-6"
                : "hidden"
            }
          >
            <div className="w-full max-w-2xl space-y-5">
              {/* Calm Welcoming Civic Heading */}
              <div className="text-center">
                <h3 className="font-display text-2xl font-bold tracking-tight text-[#0F2942] [text-wrap:balance] sm:text-3xl">
                  How can NivaranAI help you today?
                </h3>
                <p className="mt-2 text-sm text-[#475569]">
                  Report Nanded District civic issues in Marathi, Hindi, or English — zero login required
                </p>
              </div>

              {/* Elevated Rounded-2xl Civic Composer */}
              <div className="rounded-2xl border border-[#CBD5E1] bg-white p-3 shadow-[0_8px_30px_-16px_rgba(15,41,66,0.18)] transition-colors duration-150 focus-within:border-[#10B981] focus-within:ring-2 focus-within:ring-[#10B981]/20">
                <label htmlFor="complaint-textarea" className="sr-only">
                  Describe your issue in Marathi, Hindi, or English
                </label>

                {beforePhotoPreview && (
                  <div className="mb-2 flex items-center gap-2">
                    <div className="relative inline-flex items-center gap-2 rounded-lg border border-[#E2E8EE] bg-[#F8FAFC] p-1.5 pr-7">
                      <img
                        src={beforePhotoPreview}
                        alt="Attached before photo"
                        className="h-10 w-10 rounded object-cover"
                      />
                      <span className="max-w-[160px] truncate text-xs font-medium text-[#0F2942]">
                        {beforePhotoFile?.name || "Photo attached"}
                      </span>
                      <button
                        type="button"
                        onClick={clearBeforePhoto}
                        aria-label="Remove attached photo"
                        className="absolute right-1.5 top-1.5 rounded-full bg-white p-0.5 text-[#475569] shadow-sm hover:text-[#BE123C]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                )}

                <textarea
                  ref={composerRef}
                  id="complaint-textarea"
                  aria-label="Describe your issue in Marathi, Hindi, or English"
                  rows={3}
                  maxLength={MAX_COMPLAINT_LENGTH}
                  value={complaintText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setComplaintText(val);
                    if (
                      !val.trim() ||
                      (activeDemoPreset &&
                        Math.abs(val.length - presetBaseText.length) > 15)
                    ) {
                      setActiveDemoPreset(null);
                    }
                  }}
                  placeholder={LANGUAGE_PLACEHOLDERS[language] || "Describe your issue in Marathi, Hindi, or English..."}
                  className="max-h-[260px] min-h-[84px] w-full resize-none bg-transparent px-2 py-1.5 text-sm leading-relaxed text-[#0F2942] placeholder:text-[#64748B] focus:outline-none"
                />

                {/* Integrated Bottom Action Bar */}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp"
                      onChange={(e) => handleBeforePhotoChange(e.target.files?.[0])}
                      className="sr-only"
                    />
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      title="Attach before photo (max 5 MB)"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#E2E8EE] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F2942] transition-colors hover:border-[#CBD5E1] hover:bg-white"
                    >
                      <Paperclip className="h-3.5 w-3.5 text-[#475569]" />
                      <span>Photo</span>
                    </button>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={hideIdentity}
                      aria-label="Hide Identity — DPDP Privacy Mode"
                      onClick={() => setHideIdentity((v) => !v)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                        hideIdentity
                          ? "border-[#10B981] bg-[#ECFDF5] text-[#047857]"
                          : "border-[#E2E8EE] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1] hover:bg-white"
                      }`}
                    >
                      <Lock className="h-3.5 w-3.5" />
                      <span>{hideIdentity ? "Identity Hidden" : "Hide Identity"}</span>
                    </button>

                    <span
                      className={`ml-1 font-mono text-xs tabular-nums ${
                        complaintText.length >= MAX_COMPLAINT_LENGTH - 150
                          ? "font-semibold text-[#92400E]"
                          : "text-[#64748B]"
                      }`}
                    >
                      {complaintText.length}/{MAX_COMPLAINT_LENGTH}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {complaintText.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearComplaint}
                        aria-label="Clear complaint text"
                        className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F2942]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Clear</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!speechSupported}
                      onClick={toggleVoiceInput}
                      title={
                        speechSupported
                          ? "Speak (MR / HI / EN)"
                          : "Voice input requires Chrome or Edge"
                      }
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                        !speechSupported
                          ? "cursor-not-allowed border-[#E2E8EE] bg-[#F1F5F9] text-[#94A3B8]"
                          : listening
                          ? "border-[#BE123C] bg-[#BE123C] text-white"
                          : "border-[#E2E8EE] bg-[#F8FAFC] text-[#0F2942] hover:border-[#CBD5E1] hover:bg-white"
                      }`}
                    >
                      {listening ? (
                        <>
                          <span className="h-2 w-2 animate-ping rounded-full bg-white" />
                          <MicOff className="h-3.5 w-3.5" />
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Mic className="h-3.5 w-3.5 text-[#10B981]" />
                          <span className="hidden sm:inline">Speak</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={extracting || !complaintText.trim()}
                      onClick={() => handleExtract()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0F2942] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#173B5E] disabled:cursor-not-allowed disabled:bg-[#CBD5E1] disabled:text-[#64748B]"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{extracting ? "Analyzing..." : "Submit"}</span>
                    </button>
                  </div>
                </div>
              </div>

              {error && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-[#BE123C]">
                  {error}
                </div>
              )}

              {/* Subtle 1-line Trust Footer + Discreet Demo Controls Toggle */}
              <div className="space-y-3 text-center">
                <p className="text-xs text-[#64748B]">
                  Offline safe · AI-assisted routing · Final verification by you
                </p>

                {IS_DEMO_MODE && (
                  <div className="flex flex-col items-center">
                    <button
                      type="button"
                      onClick={() => setShowDemoControls((v) => !v)}
                      aria-expanded={showDemoControls}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2942]/75 transition-colors duration-150 hover:text-[#0F2942]"
                    >
                      <ChevronRight
                        className={`h-3.5 w-3.5 transition-transform duration-150 ${
                          showDemoControls ? "rotate-90" : ""
                        }`}
                      />
                      <span className="ml-1 inline-flex items-center gap-1">
                        <span>Demo Controls</span>
                        {simulateOffline && (
                          <span className="ml-1 rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#C6284B]">
                            OFFLINE
                          </span>
                        )}
                      </span>
                      {Number(simulatedHoursAgo) > 0 && (
                        <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#B45309]">
                          {simulatedHoursAgo}h
                        </span>
                      )}
                    </button>
                  </div>
                  )}
                </div>

                  {IS_DEMO_MODE && (
                  <AnimatePresence initial={false}>
                  {showDemoControls && (
                    <motion.div
                      variants={DISCLOSURE_VARIANTS}
                      initial="initial"
                      animate="animate"
                      exit="exit"
                      className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#0F2942]/[0.14] bg-[#F1F5F9] px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <Clock className="h-3.5 w-3.5 text-[#B45309]" />
                        <label
                          htmlFor="demo-age-hours"
                          className="text-xs font-semibold text-[#0F2942]"
                        >
                          Demo Age
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {TIME_WARP_CHIPS.map((chip) => {
                          const active = Number(simulatedHoursAgo) === chip.hours;
                          return (
                            <button
                              key={chip.hours}
                              type="button"
                              onClick={() => setSimulatedHoursAgo(chip.hours)}
                              className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold tabular-nums transition-colors duration-150 ${
                                active
                                  ? chip.hours >= 96
                                    ? "border-amber-400 bg-amber-100 text-[#B45309]"
                                    : "border-[#0F2942] bg-[#0F2942] text-white shadow-2xs"
                                  : "border-[#0F2942]/[0.16] bg-white text-[#0F2942] hover:border-[#DCEBF3] hover:bg-[#DCEBF3]/20"
                              }`}
                            >
                              {chip.label}
                            </button>
                          );
                        })}
                        <input
                          id="demo-age-hours"
                          type="number"
                          min="0"
                          max="720"
                          value={simulatedHoursAgo}
                          onChange={(e) => setSimulatedHoursAgo(e.target.value)}
                          className="ml-1 w-16 rounded-md border border-[#0F2942]/[0.16] bg-white px-2 py-1 text-center font-mono text-xs font-semibold tabular-nums text-[#0F2942] focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#DCEBF3]/75"
                        />
                        <span className="text-[11px] font-medium text-[#0F2942]/70">hrs</span>
                      </div>

                      {/* Extension 05: Simulate Offline Toggle */}
                      <div className="flex w-full items-center justify-between gap-3 border-t border-[#0F2942]/10 pt-2.5">
                        <div className="flex items-center gap-2">
                          <WifiOff
                            className={`h-3.5 w-3.5 ${
                              simulateOffline ? "text-[#C6284B]" : "text-[#667786]"
                            }`}
                          />
                          <div>
                            <span className="text-xs font-semibold text-[#0F2942]">
                              Simulate Offline
                            </span>
                            <span className="ml-2 text-[11px] text-[#667786]">
                              Queue submissions locally with locked Idempotency-Key
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={simulateOffline}
                          onClick={() => {
                            const next = !simulateOffline;
                            setSimulateOffline(next);
                            if (!next) {
                              setTimeout(() => handleDrainOutbox(), 100);
                            }
                          }}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150 ${
                            simulateOffline
                              ? "border-[#C6284B] bg-[#C6284B]"
                              : "border-[#CBD5E1] bg-white"
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full transition-transform duration-150 ${
                              simulateOffline
                                ? "translate-x-5 bg-white"
                                : "translate-x-1 bg-[#667786]"
                            }`}
                          />
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                )}
            </div>
          </motion.section>

          {/* Extension 05: Pending Offline Retry Card */}
          {activeView === "complaint" && offlineOutbox.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-4 shadow-[0_1px_2px_rgba(16,43,67,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 pb-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#92400E]">
                  <WifiOff className="h-4 w-4 text-[#D97706]" />
                  <span>Pending Offline Retry ({offlineOutbox.length})</span>
                </div>
                <button
                  type="button"
                  disabled={syncingOutbox || simulateOffline}
                  onClick={handleDrainOutbox}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[#102B43] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#163A59] disabled:opacity-45"
                >
                  <RefreshCw className={`h-3 w-3 ${syncingOutbox ? "animate-spin" : ""}`} />
                  {syncingOutbox ? "Retrying..." : "Retry Now"}
                </button>
              </div>
              <div className="mt-2.5 space-y-2">
                {offlineOutbox.map((item) => (
                  <div
                    key={item.idempotencyKey || item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs"
                  >
                    <span className="truncate text-[#172B3A]">
                      {item.preview || item.payload?.complaint_text || "Queued grievance"}
                    </span>
                    <span className="rounded border border-[#E2E8EE] bg-[#F5F8FA] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#102B43]">
                      Key: {String(item.idempotencyKey || item.id || "").slice(0, 12)}…
                    </span>
                  </div>
                ))}
              </div>
              {simulateOffline && (
                <p className="mt-2 text-[11px] font-medium text-[#92400E]">
                  Turn off &quot;Simulate Offline&quot; in Demo Controls to automatically sync and receive a single GRV Ticket ID.
                </p>
              )}
            </div>
          )}

          {/* Stage 2: Confirmation Gate */}
          <AnimatePresence>
            {draftResult && (
              <motion.form
                key="confirmation-gate"
                variants={MODAL_PANEL_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                onSubmit={handleConfirmSubmit}
                className={`overflow-hidden rounded-2xl border bg-white shadow-[0_12px_32px_-12px_rgba(15,41,66,0.18)] ${
                  isSensitiveDraft ? "border-rose-400" : "border-[#DCEBF3]"
                }`}
              >
                <div
                  className={`flex flex-wrap items-start justify-between gap-3 px-6 py-4 text-white ${
                    isSensitiveDraft ? "bg-[#BE123C]" : "bg-[#0F2942]"
                  }`}
                >
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-white/90">
                      Human-in-the-Loop Confirmation Gate
                    </span>
                    <h3 className="mt-1 font-display text-sm font-semibold leading-snug text-white">
                      {/automated review fallback|unstructured\/unavailable|llm response|keyword fallback classifier/i.test(
                        draftResult.draft.confirmation_prompt || ""
                      )
                        ? "Assigned for officer verification"
                        : draftResult.draft.confirmation_prompt}
                    </h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span className="rounded border border-white/25 bg-white/15 px-2 py-0.5 font-semibold uppercase text-white">
                      {confirmedLang || draftResult.draft.original_language}
                    </span>
                    <span
                      title="AI extraction confidence — please review and adjust fields below before filing"
                      className="rounded border border-white/25 bg-white/15 px-2.5 py-0.5 font-bold text-white"
                    >
                      {(draftResult.draft.confidence * 100).toFixed(0)}% AI conf
                    </span>
                  </div>
                </div>

                <div className="space-y-4 p-6">
                  {isSensitiveDraft && (
                    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-[#BE123C]">
                      <div className="flex items-start gap-2.5">
                        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <span className="font-bold">
                            Sensitive — PII masked in public views:
                          </span>{" "}
                          Personal identifiers and exact locality are masked, and a human review officer will handle this case.
                        </div>
                      </div>
                      <StatusBadge status="IDENTITY HIDDEN" icon={Lock} />
                    </div>
                  )}

                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-[11px] font-semibold text-[#0F2942]">
                        Category
                      </label>
                      <select
                        value={confirmedCatId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setConfirmedCatId(nextId);
                          const nextCat = categories.find((c) => c.category_id === nextId);
                          if (nextCat && (nextCat.sensitive || nextCat.identity_hiding)) {
                            setHideIdentity(true);
                          }
                        }}
                        className={civicInputClass}
                      >
                        {categories.map((c) => (
                          <option key={c.category_id} value={c.category_id}>
                            {c.category_id} · {c.category} — {c.subcategory}
                            {c.sensitive ? " [SENSITIVE]" : ""}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-[11px] font-semibold text-[#0F2942]">
                        Subcategory / Department
                      </label>
                      <div className="flex min-h-[34px] flex-wrap items-center justify-between gap-1.5 rounded-lg border border-[#0F2942]/20 bg-[#F1F5F9] px-3 py-1.5 text-xs text-[#0F2942]">
                        <span className="font-medium">
                          {selectedCategoryMeta
                            ? `${selectedCategoryMeta.subcategory} · ${selectedCategoryMeta.responsible_department_name}`
                            : "Auto-matched department"}
                        </span>
                        <span className="rounded bg-[#DCEBF3]/40 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#0F2942]">
                          SLA {selectedCategoryMeta?.sla_days ?? draftResult.policy_preview?.sla_days ?? 7}d
                        </span>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-[11px] font-semibold text-[#0F2942]">
                        Taluka (Broad Location)
                      </label>
                      <select
                        value={confirmedTaluka}
                        onChange={(e) => setConfirmedTaluka(e.target.value)}
                        className={civicInputClass}
                      >
                        {TALUKAS.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-[11px] font-semibold text-[#0F2942]">
                        Locality / Ward
                      </label>
                      <input
                        type="text"
                        value={confirmedLocality}
                        onChange={(e) => setConfirmedLocality(e.target.value)}
                        className={civicInputClass}
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-[11px] font-semibold text-[#0F2942]">
                        Urgency / Priority
                      </label>
                      <select
                        value={confirmedUrgency}
                        onChange={(e) => setConfirmedUrgency(e.target.value)}
                        className={civicInputClass}
                      >
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                        <option value="Critical">Critical</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-[11px] font-semibold text-[#0F2942]">
                        Language
                      </label>
                      <select
                        value={confirmedLang}
                        onChange={(e) => setConfirmedLang(e.target.value)}
                        className={civicInputClass}
                      >
                        <option value="auto">Auto Detect (MR / HI / EN)</option>
                        <option value="mr">Marathi (मराठी)</option>
                        <option value="hi">Hindi (हिन्दी)</option>
                        <option value="en">English (EN)</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <label className="text-[11px] font-semibold text-[#0F2942]">
                          Extracted Summary (Editable)
                        </label>
                        <span className="text-[11px] text-[#0F2942]/65">
                          AI confidence:{" "}
                          <strong className="font-mono tabular-nums text-[#0F2942]">
                            {(draftResult.draft.confidence * 100).toFixed(0)}%
                          </strong>{" "}
                          — verify before filing
                        </span>
                      </div>
                      <textarea
                        rows={2}
                        maxLength={1000}
                        value={confirmedSummary}
                        onChange={(e) => setConfirmedSummary(e.target.value)}
                        className={civicInputClass}
                      />
                    </div>
                  </div>

                  {/* Prominent Hide My Identity Switch synced inside Confirmation Gate */}
                  <div className="flex flex-col gap-2 rounded-xl border border-[#0F2942]/15 bg-[#F1F5F9] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#0F2942]">
                        <Lock className="h-3.5 w-3.5 shrink-0 text-[#0D7A5F]" />
                        <span>Hide My Identity</span>
                        {isSensitiveDraft && (
                          <span className="rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-[#BE123C]">
                            Sensitive — PII masked in public views
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#0F2942]/70">
                        {isCategorySensitive
                          ? "Enforced automatically for sensitive categories under DPDP guardrails."
                          : "Masks contact numbers, emails, and IDs before public logging."}
                      </p>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={hideIdentity || isCategorySensitive}
                      disabled={isCategorySensitive}
                      aria-label="Hide My Identity"
                      onClick={() => setHideIdentity((v) => !v)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-80 ${
                        hideIdentity || isCategorySensitive
                          ? "border-[#0D7A5F] bg-[#0D7A5F]"
                          : "border-[#0F2942]/30 bg-slate-200"
                      }`}
                    >
                      <motion.span
                        layout
                        transition={SPRING_POP}
                        className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm ${
                          hideIdentity || isCategorySensitive
                            ? "translate-x-5"
                            : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>

                  {draftResult.draft.missing_details?.length > 0 && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-[#B45309]">
                      <span className="font-bold">
                        Helpful Details:
                      </span>{" "}
                      {draftResult.draft.missing_details.join(" | ")}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#0F2942]/[0.12] pt-4">
                    <DisplacementButton
                      type="button"
                      variant="secondary"
                      disabled={submitting}
                      onClick={() => setDraftResult(null)}
                    >
                      Edit Text
                    </DisplacementButton>
                    <DisplacementButton
                      type="submit"
                      variant="emerald"
                      disabled={submitting}
                    >
                      {submitting ? (
                        <KineticLoader label="Filing Grievance" />
                      ) : (
                        <>
                          <Send className="h-3.5 w-3.5" />
                          Confirm &amp; File Grievance
                        </>
                      )}
                    </DisplacementButton>
                  </div>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          {/* Submitted Confirmation Receipt */}
          <AnimatePresence>
            {submittedResult && (
              <motion.section
                key="submitted-receipt"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22, ease: EASE_SMOOTH }}
                className="rounded-2xl border border-[#0D7A5F]/40 bg-white p-6 shadow-[0_2px_12px_rgba(13,122,95,0.10)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#0F2942]/[0.12] pb-3.5">
                  <div className="flex flex-wrap items-center gap-2 text-[#0D7A5F]">
                    <CheckCircle2 className="h-5 w-5" />
                    <span className="font-mono text-sm font-bold tabular-nums">
                      {submittedResult.grievance.grievance_id}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyTicketId(submittedResult.grievance.grievance_id)
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-[#0F2942]/20 bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-semibold text-[#0F2942] transition-colors duration-150 hover:border-[#DCEBF3] hover:bg-[#DCEBF3]/25"
                    >
                      {copiedId === submittedResult.grievance.grievance_id ? (
                        <>
                          <Check className="h-3 w-3 text-[#0D7A5F]" />
                          <span className="text-[#0D7A5F]">Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy ID</span>
                        </>
                      )}
                    </button>
                    {(() => {
                      const pill = getAsyncLifecyclePill(
                        submittedResult.lifecycle_state || submittedResult.grievance?.status
                      );
                      return (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${pill.style}`}
                        >
                          {pill.isProcessing && (
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#0F2942]" />
                          )}
                          {pill.label}
                        </span>
                      );
                    })()}
                  </div>
                  <div className="flex items-center gap-2">
                    {submittedResult.langfuse_trace_url && (
                      <a
                        href={submittedResult.langfuse_trace_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#0F2942]/[0.16] bg-[#F1F5F9] px-2.5 py-1.5 text-xs font-semibold text-[#0F2942] transition-colors duration-150 hover:border-[#DCEBF3] hover:bg-white"
                      >
                        Trace Link <ArrowUpRight className="h-3.5 w-3.5 text-[#0D7A5F]" />
                      </a>
                    )}
                    {submittedResult.trace_spans?.length > 0 && (
                      <DisplacementButton
                        type="button"
                        variant="primary"
                        onClick={() =>
                          onOpenTrace(submittedResult.grievance.grievance_id, submittedResult)
                        }
                      >
                        Inspect Trace
                      </DisplacementButton>
                    )}
                  </div>
                </div>

                {pollingTicketId && !submittedResult.is_terminal && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-[#94BCCF] bg-[#DCEBF3]/25 px-3.5 py-2.5 text-xs font-medium text-[#0F2942]">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-[#0F2942]" />
                    <span>
                      Ticket registered! Checking live 5-agent triage &amp; department assignment every 2s…
                    </span>
                  </div>
                )}

                {pollingTimedOut && !submittedResult.is_terminal && (
                  <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-[#B45309]">
                    Your grievance is queued in background processing. Use Track Grievance on the right with{" "}
                    <span className="font-mono font-bold">
                      {submittedResult.grievance.grievance_id}
                    </span>{" "}
                    to check progress anytime.
                  </div>
                )}

                <p className="mt-3 rounded-xl border border-[#0F2942]/[0.14] bg-[#F1F5F9] p-3.5 text-xs leading-relaxed text-[#0F2942]">
                  {submittedResult.grievance.ai_summary}
                </p>

                <div className="mt-4 grid gap-2.5 text-xs sm:grid-cols-4">
                  <div className="rounded-xl border border-[#0F2942]/[0.14] bg-[#F1F5F9] p-3">
                    <div className="text-[11px] font-medium text-[#0F2942]/70">
                      Status
                    </div>
                    <div className="mt-1.5">
                      <StatusBadge status={submittedResult.grievance.status} />
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#0F2942]/[0.14] bg-[#F1F5F9] p-3">
                    <div className="text-[11px] font-medium text-[#0F2942]/70">
                      Priority
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold tabular-nums text-[#0F2942]">
                      {submittedResult.grievance.priority_score} / 10
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#0F2942]/[0.14] bg-[#F1F5F9] p-3">
                    <div className="text-[11px] font-medium text-[#0F2942]/70">
                      Department
                    </div>
                    <div className="mt-1 font-semibold text-[#0F2942]">
                      {submittedResult.grievance.department_name}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#0F2942]/[0.14] bg-[#F1F5F9] p-3">
                    <div className="text-[11px] font-medium text-[#0F2942]/70">
                      SLA Status
                    </div>
                    <div
                      className={`mt-1 font-mono font-bold tabular-nums ${
                        submittedResult.grievance.sla_breach_risk
                          ? "text-[#B45309]"
                          : "text-[#0D7A5F]"
                      }`}
                    >
                      {submittedResult.grievance.sla_breach_risk
                        ? "AT RISK"
                        : "ON TRACK"}{" "}
                      ({submittedResult.grievance.sla_days}d)
                    </div>
                  </div>
                </div>
              </motion.section>
            )}
          </AnimatePresence>

          {/* Compact Recent Filed Tickets + Civic Assurance Card (Balances Left & Right Columns) */}
          <motion.section
            variants={STAGGER_ITEM}
            className="rounded-2xl border border-[#0F2942]/20 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_24px_-14px_rgba(15,41,66,0.14)]"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-sm font-semibold tracking-normal text-[#0F2942]">
                Recent Filed Tickets
              </h4>
              <span className="text-xs font-medium text-[#475569]">
                This browser
              </span>
            </div>

            {recentTickets.length > 0 ? (
              <div className="mt-3 space-y-2">
                <AnimatePresence initial={false}>
                {recentTickets.map((item) => (
                  <motion.div
                    key={item.grievance_id}
                    variants={DISCLOSURE_VARIANTS}
                    initial="initial"
                    animate="animate"
                    exit="exit"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0F2942]/15 bg-[#FFFFFF] px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-mono font-bold tabular-nums text-[#0F2942]">
                        {item.grievance_id}
                      </span>
                      <span className="break-words text-xs font-medium text-[#475569]">
                        {item.category}
                      </span>
                      <StatusBadge status={item.status} />
                    </div>

                    <div className="relative z-10 flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyTicketId(item.grievance_id)}
                        className="relative z-10 inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#E2E8EE] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#102B43] transition-colors duration-150 hover:border-[#10866B] hover:bg-[#F5F8FA]"
                      >
                        {copiedId === item.grievance_id ? (
                          <>
                            <Check className="h-3 w-3 text-[#10866B]" />
                            <span className="text-[#10866B]">Copied!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTrackFromRecent(item.grievance_id)}
                        className="relative z-10 inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#102B43] bg-[#102B43] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors duration-150 hover:bg-[#163A59]"
                      >
                        <span>Track Now</span>
                      </button>
                    </div>
                  </motion.div>
                ))}
                </AnimatePresence>
              </div>
            ) : (
              <p className="mt-2.5 text-xs text-[#0F2942]/70">
                Your recently filed ticket IDs will appear here for quick tracking.
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#0F2942]/10 pt-3.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCEBF3] bg-[#DCEBF3]/30 px-3 py-1 text-[11px] font-semibold text-[#0F2942]">
                <CheckCircle2 className="h-3 w-3 text-[#0D7A5F]" />
                MR / HI / EN Support
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCEBF3] bg-[#DCEBF3]/30 px-3 py-1 text-[11px] font-semibold text-[#0F2942]">
                <ShieldCheck className="h-3 w-3 text-[#0D7A5F]" />
                DPDP Privacy Masking
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCEBF3] bg-[#DCEBF3]/30 px-3 py-1 text-[11px] font-semibold text-[#0F2942]">
                <Clock className="h-3 w-3 text-[#0F2942]" />
                Nanded District SLA
              </span>
            </div>
          </motion.section>
        </motion.div>

        {/* Section 2: Track Grievance */}
        <motion.div
          variants={STAGGER_CONTAINER}
          initial="hidden"
          animate="visible"
          className={
            activeView === "track" || (activeView === "complaint" && showInlineTrack)
              ? "mx-auto mt-6 flex max-w-[760px] flex-col gap-5"
              : "hidden"
          }
        >
          <motion.section variants={STAGGER_ITEM} ref={trackSectionRef} className={cardClass}>
            <div className="flex items-center gap-2.5 border-b border-[#0F2942]/[0.12] pb-4">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DCEBF3]/45 text-[#0F2942]">
                <FileSearch className="h-4 w-4" />
              </div>
              <div>
                <h3 className="font-display text-base font-semibold tracking-normal text-[#0F2942]">
                  Track Grievance
                </h3>
                <p className="text-xs text-[#0F2942]/75">
                  Check your complaint status or reopen an issue.
                </p>
              </div>
            </div>

            <form onSubmit={handleTrackLookup} className="mt-4 flex gap-2.5">
              <input
                type="text"
                value={trackId}
                onChange={(e) => setTrackId(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    lookupTicketById(trackId);
                  }
                }}
                placeholder="GRV-2026-XXXXXX"
                className="flex-1 rounded-lg border-[1.5px] border-[#0F2942]/45 bg-[#FFFFFF] px-3.5 py-2.5 font-mono text-xs tabular-nums text-[#0F2942] placeholder:text-[#0F2942]/50 hover:border-[#0F2942]/70 focus:border-[#0D7A5F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCEBF3]/70"
              />
              <DisplacementButton type="submit" variant="primary" className="px-4">
                Track
              </DisplacementButton>
            </form>

            {trackMsg && (
              <div className="mt-3 rounded-lg border border-[#0F2942]/[0.14] bg-[#F1F5F9] px-3 py-2 text-xs font-semibold text-[#0F2942]">
                {trackMsg}
              </div>
            )}

            {trackedGrievance ? (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                className="mt-4 space-y-3 rounded-xl border border-[#0F2942]/20 bg-[#F1F5F9] p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#0F2942]/[0.12] pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold tabular-nums text-[#0F2942]">
                      {trackedGrievance.grievance_id}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyTicketId(trackedGrievance.grievance_id)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#0F2942]/20 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0F2942] transition-colors duration-150 hover:border-[#DCEBF3] hover:bg-[#DCEBF3]/25"
                    >
                      {copiedId === trackedGrievance.grievance_id ? (
                        <>
                          <Check className="h-3 w-3 text-[#0D7A5F]" />
                          <span className="text-[#0D7A5F]">Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy ID</span>
                        </>
                      )}
                    </button>
                  </div>
                  <StatusBadge status={trackedGrievance.status} />
                </div>

                {["RECEIVED", "QUEUED", "PROCESSING", "FAILED_RETRYING"].includes(
                  trackedStatusUpper
                ) && (() => {
                  const livePill = getAsyncLifecyclePill(trackedStatusUpper);
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#94BCCF] bg-[#DCEBF3]/30 px-3 py-2 text-[11px] text-[#0F2942]">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-semibold ${livePill.style}`}
                      >
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#0F2942]" />
                        {livePill.label}
                      </span>
                      <span className="font-medium text-[#0F2942]/80">
                        {pollingTicketId === trackedGrievance.grievance_id
                          ? "Live 2s polling active…"
                          : "Background triage in progress"}
                      </span>
                    </div>
                  );
                })()}

                <div className="space-y-1.5 text-[#0F2942]/80">
                  <div>
                    <span className="font-semibold text-[#0F2942]">Category:</span>{" "}
                    {trackedGrievance.category} — {trackedGrievance.subcategory}
                  </div>
                  <div>
                    <span className="font-semibold text-[#0F2942]">Location:</span>{" "}
                    {trackedGrievance.broad_location_locality},{" "}
                    {trackedGrievance.broad_location_taluka}
                  </div>
                  <div>
                    <span className="font-semibold text-[#0F2942]">Update:</span>{" "}
                    {/automated review fallback|unstructured\/unavailable|llm response|keyword fallback classifier/i.test(
                      trackedGrievance.policy_gate_reason || ""
                    )
                      ? "Assigned for officer verification"
                      : trackedGrievance.policy_gate_reason}
                  </div>
                </div>

                {trackedGrievance.ai_disclosure && (
                  <div className="rounded-lg border border-[#94BCCF] bg-[#DCEBF3]/25 px-3 py-2 text-[11px] leading-relaxed text-[#0F2942]">
                    <span className="font-bold">AI Assistance Disclosure:</span>{" "}
                    {trackedGrievance.ai_disclosure}
                  </div>
                )}

                {(trackedStatusUpper === "PROPOSED_RESOLUTION" ||
                  trackedStatusUpper === "AUTO_RESOLVED") && (
                  <div className="rounded-lg border border-[#94BCCF] bg-[#DCEBF3]/25 px-3 py-2 text-[11px] font-semibold text-[#0F2942]">
                    AI Proposed Resolution — Awaiting Verification
                  </div>
                )}

                {(trackedGrievance.corrective_action_note || trackedGrievance.resolution_text) && (
                  <div className="space-y-1 rounded-lg border border-[#0D7A5F]/35 bg-[#ECFDF5] p-2.5 text-[#0D7A5F]">
                    <div>
                      <span className="font-bold">Corrective Action Taken:</span>{" "}
                      {trackedGrievance.corrective_action_note || trackedGrievance.resolution_text}
                    </div>
                    {(trackedGrievance.resolved_by || trackedGrievance.work_order_ref) && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#0F2942]/80">
                        {trackedGrievance.resolved_by && (
                          <span>
                            Accountable Officer: <b>{trackedGrievance.resolved_by}</b>
                          </span>
                        )}
                        {trackedGrievance.work_order_ref && (
                          <span className="font-mono">
                            Ref: <b>{trackedGrievance.work_order_ref}</b>
                          </span>
                        )}
                      </div>
                    )}
                    {trackedGrievance.proof_photo_url && (
                      <div className="mt-1.5 flex items-center gap-2.5 rounded-md border border-[#0D7A5F]/25 bg-white p-1.5">
                        <img
                          src={trackedGrievance.proof_photo_url}
                          alt="After-work resolution proof"
                          className="h-12 w-12 rounded object-cover"
                        />
                        <div className="text-[11px] text-[#0F2942]">
                          <div className="font-semibold text-[#0D7A5F]">After-Work Proof Photo Attached</div>
                          {trackedGrievance.proof_photo_url.startsWith("http") && (
                            <a
                              href={trackedGrievance.proof_photo_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-[#0F2942] underline"
                            >
                              Open proof image <ArrowUpRight className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Two-Key Citizen Verification Gate when Disposed */}
                {["RESOLVED", "PROPOSED_RESOLUTION", "AUTO_RESOLVED"].includes(
                  trackedStatusUpper
                ) &&
                  !trackedGrievance.citizen_verified && (
                    <div className="space-y-2.5 rounded-xl border border-[#0D7A5F]/35 bg-white p-3">
                      <div className="text-xs font-bold text-[#0F2942]">
                        Verify Substantive Outcome
                      </div>
                      <input
                        type="text"
                        maxLength={500}
                        value={verifyFeedback}
                        onChange={(e) => setVerifyFeedback(e.target.value)}
                        placeholder="Optional feedback on action delivered..."
                        className="w-full rounded-lg border-[1.5px] border-[#0F2942]/45 bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#0F2942] placeholder:text-[#0F2942]/45 focus:border-[#0D7A5F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCEBF3]/70"
                      />
                      <div className="flex flex-wrap gap-2">
                        <DisplacementButton
                          type="button"
                          variant="emerald"
                          disabled={verifyingOutcome}
                          onClick={() => handleVerifyOutcome(true)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Action Delivered (Verify Closed)
                        </DisplacementButton>
                        <DisplacementButton
                          type="button"
                          variant="dangerOutline"
                          disabled={verifyingOutcome}
                          onClick={() => handleVerifyOutcome(false)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Not Fixed Yet (Reopen &amp; Escalate)
                        </DisplacementButton>
                      </div>
                    </div>
                  )}

                {(trackedStatusUpper === "VERIFIED_RESOLVED" || trackedGrievance.citizen_verified) && (
                  <div className="flex items-center gap-2 rounded-lg border border-[#0D7A5F]/40 bg-[#ECFDF5] px-3 py-2 text-xs font-semibold text-[#0D7A5F]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Citizen-Verified Closure Confirmed</span>
                  </div>
                )}

                <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-[#B45309]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    SLA:{" "}
                    <b>
                      {trackedGrievance.sla_breach_risk
                        ? "AT RISK"
                        : "ON TRACK"}
                    </b>{" "}
                    ({trackedGrievance.sla_days}d)
                  </span>
                </div>

                {trackedGrievance.sensitive && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 font-semibold text-[#BE123C]">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    Protected under officer review
                  </div>
                )}

                <div className="border-t border-[#0F2942]/[0.12] pt-3">
                  {trackedStatusUpper === "DISPUTED_REOPENED" ? (
                    <div className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-[#BE123C]">
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                      <span>
                        Dispute reopened — escalated for mandatory human officer review.
                      </span>
                    </div>
                  ) : trackedStatusUpper === "VERIFIED_RESOLVED" || trackedGrievance.citizen_verified ? null : !showDisputeBox ? (
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <span className="font-medium text-[#0F2942]/80">
                        {["RESOLVED", "PROPOSED_RESOLUTION", "AUTO_RESOLVED"].includes(
                          trackedStatusUpper
                        )
                          ? "Issue still unresolved after closure?"
                          : "Need to escalate or contest this status?"}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowDisputeBox(true);
                          setDisputeError("");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#0F2942] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F2942] transition-colors duration-150 hover:bg-[#0F2942] hover:text-white"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Dispute / Reopen
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleRaiseDispute} className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="dispute-reason-textarea"
                          className="font-semibold text-[#0F2942]"
                        >
                          Reason to Dispute / Reopen
                        </label>
                        <span className="font-mono text-[10px] tabular-nums text-[#0F2942]/65">
                          {disputeReason.length} / 1500
                        </span>
                      </div>
                      <textarea
                        id="dispute-reason-textarea"
                        rows={3}
                        maxLength={1500}
                        value={disputeReason}
                        onChange={(e) => {
                          const v = e.target.value;
                          setDisputeReason(v);
                          if (disputeError && v.trim().length >= 5) {
                            setDisputeError("");
                          }
                        }}
                        placeholder="Describe what remains unresolved (minimum 5 characters)..."
                        className="w-full rounded-lg border-[1.5px] border-[#0F2942]/45 bg-white px-3 py-2 text-xs text-[#0F2942] placeholder:text-[#0F2942]/45 focus:border-[#0D7A5F] focus:outline-none focus:ring-2 focus:ring-[#DCEBF3]/70"
                      />
                      {disputeError && (
                        <div
                          role="alert"
                          className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-[#BE123C]"
                        >
                          {disputeError}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <DisplacementButton
                          type="button"
                          variant="secondary"
                          disabled={disputing}
                          onClick={() => {
                            setShowDisputeBox(false);
                            setDisputeError("");
                          }}
                        >
                          Cancel
                        </DisplacementButton>
                        <DisplacementButton
                          type="submit"
                          variant="danger"
                          disabled={disputing}
                        >
                          {disputing ? (
                            <KineticLoader label="Reopening" />
                          ) : (
                            "Submit Reopen Request"
                          )}
                        </DisplacementButton>
                      </div>
                    </form>
                  )}
                </div>
              </motion.div>
            ) : (
              <div className="mt-4 rounded-xl border-[1.5px] border-dashed border-[#0F2942]/45 bg-[#F2F7F9] p-5 text-center text-xs leading-relaxed text-[#0F2942]/80">
                Enter your{" "}
                <span className="font-mono font-semibold text-[#0F2942]">
                  GRV-2026-…
                </span>{" "}
                reference ID above to view live status.
              </div>
            )}
          </motion.section>
          {trackedGrievance?.grievance_id && (
            <LinkedTasksCard
              grievanceId={trackedGrievance.grievance_id}
              sourceText={trackedGrievance.raw_text || trackedGrievance.summary || ""}
              canEdit={false}
            />
          )}
        </motion.div>

        {/* Section 3: How It Works */}
        <motion.div
          variants={STAGGER_CONTAINER}
          initial="hidden"
          animate="visible"
          className={activeView === "how" ? "mx-auto flex max-w-3xl flex-col gap-6" : "hidden"}
        >
          {/* Friendly 4-Step Vertical How It Works Card */}
          <motion.section variants={STAGGER_ITEM} className={cardClass}>
            <div className="border-b border-[#0F2942]/[0.12] pb-3.5">
              <h4 className="font-display text-base font-semibold tracking-normal text-[#0F2942]">
                How it works
              </h4>
            </div>

            <ol className="mt-4 space-y-2.5">
              {HOW_IT_WORKS_STEPS.map((item, idx) => {
                const state = howItWorksStates[idx];
                const isActive = state === "active";
                const isDone = state === "done";
                return (
                  <li
                    key={item.step}
                    className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors duration-150 ${
                      isActive
                        ? "border-[#94BCCF] bg-[#DCEBF3]/35"
                        : isDone
                        ? "border-[#0D7A5F]/35 bg-emerald-50/70"
                        : "border-[#0F2942]/[0.12] bg-[#F1F5F9]"
                    }`}
                  >
                    <motion.span
                      key={`${item.step}-${state}`}
                      initial={{ scale: 0.85, opacity: 0.7 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={SPRING_POP}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold tabular-nums ${
                        isActive
                          ? "bg-[#0F2942] text-white"
                          : isDone
                          ? "bg-[#0D7A5F] text-white"
                          : "border border-[#0F2942]/[0.18] bg-white text-[#0F2942]"
                      }`}
                    >
                      {isDone ? <Check className="h-3.5 w-3.5" /> : item.step}
                    </motion.span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#0F2942]">
                        {item.title}
                      </div>
                      <div className="mt-0.5 text-xs text-[#0F2942]/75">
                        {item.desc}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </motion.section>
        </motion.div>
      </div>
      </div>
    </div>
  );
}
