import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileSearch,
  Lock,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
} from "lucide-react";
import { api } from "../api";
import {
  EASE_SMOOTH,
  SPRING_GENTLE,
  STAGGER_CONTAINER,
  STAGGER_ITEM,
} from "../lib/motion";
import VelourBolster from "./VelourBolster";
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
  "w-full rounded-lg border border-[#36415A]/[0.16] bg-[#F7FAFB] px-3 py-2 text-xs text-[#36415A] placeholder:text-[#36415A]/45 focus:border-[#36415A] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/75";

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

const cardClass =
  "rounded-2xl border border-[#36415A]/20 bg-white p-6 lg:p-7 shadow-[0_1px_2px_rgba(54,65,90,0.04),0_12px_28px_-14px_rgba(54,65,90,0.12)]";

export default function CitizenPortal({
  categories,
  onSubmitted,
  onOpenTrace,
}) {
  const [language, setLanguage] = useState("auto");
  const [complaintText, setComplaintText] = useState("");
  const [simulatedHoursAgo, setSimulatedHoursAgo] = useState(0);
  const [showDemoControls, setShowDemoControls] = useState(false);
  const [listening, setListening] = useState(false);

  const [extracting, setExtracting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [draftResult, setDraftResult] = useState(null);
  const [confirmedCatId, setConfirmedCatId] = useState("");
  const [confirmedTaluka, setConfirmedTaluka] = useState("Nanded");
  const [confirmedLocality, setConfirmedLocality] = useState("");
  const [confirmedUrgency, setConfirmedUrgency] = useState("Medium");
  const [confirmedSummary, setConfirmedSummary] = useState("");

  const [submittedResult, setSubmittedResult] = useState(null);
  const [draftIdempotencyKey, setDraftIdempotencyKey] = useState("");
  const [pollingTicketId, setPollingTicketId] = useState("");
  const [pollingTimedOut, setPollingTimedOut] = useState(false);

  const [trackId, setTrackId] = useState("");
  const [trackedGrievance, setTrackedGrievance] = useState(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [trackMsg, setTrackMsg] = useState("");
  const [activeDemoPreset, setActiveDemoPreset] = useState(null);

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

  const activeHowItWorksStep = submittedResult || trackedGrievance
    ? 3
    : submitting
    ? 2
    : draftResult
    ? 1
    : 0;

  const toggleVoiceInput = () => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError(
        "Web Speech API is not supported in this browser. Please type your complaint."
      );
      return;
    }
    if (listening) return;

    const recognition = new SpeechRecognition();
    recognition.lang =
      language === "mr" ? "mr-IN" : language === "hi" ? "hi-IN" : "en-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    setListening(true);
    setError("");
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setComplaintText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      setListening(false);
    };
    recognition.onerror = () => {
      setListening(false);
      setError("Voice capture did not complete. Please try again or type text.");
    };
    recognition.onend = () => setListening(false);
    recognition.start();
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
      const newKey =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      setDraftIdempotencyKey(newKey);
      setConfirmedCatId(data.draft.suggested_category_id);
      setConfirmedTaluka(data.draft.broad_location_taluka);
      setConfirmedLocality(data.draft.broad_location_locality);
      setConfirmedUrgency(data.draft.urgency);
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
    try {
      const data = await api.submitGrievance(
        {
          complaint_text: complaintText,
          original_language: language,
          confirmed_category_id: confirmedCatId,
          confirmed_taluka: confirmedTaluka,
          confirmed_locality: confirmedLocality,
          confirmed_urgency: confirmedUrgency,
          confirmed_summary: confirmedSummary,
          simulated_hours_ago: Number(simulatedHoursAgo) || 0,
        },
        draftIdempotencyKey
      );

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

      if (data.poll_url && ticketId) {
        setPollingTicketId(ticketId);
      } else {
        onSubmitted?.();
      }
    } catch (err) {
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
      setComplaintText(txt);
      setSimulatedHoursAgo(0);
      handleExtract(txt, "en", 0);
    } else if (preset === "sensitive") {
      const txt =
        "Confidential: Facing repeated domestic violence and threats near Vazirabad, Nanded. My phone is 9823009911, please hide my identity and assign a protection officer.";
      setLanguage("en");
      setComplaintText(txt);
      setSimulatedHoursAgo(0);
      handleExtract(txt, "en", 0);
    } else if (preset === "sla_dup") {
      const txt =
        "Degloor Bus Stand पासून मुख्य रस्त्यावर मोठे खड्डे पडले आहेत, शाळेच्या बसेस अडकतात आणि अपघात होत आहेत.";
      setLanguage("mr");
      setComplaintText(txt);
      setSimulatedHoursAgo(192);
      handleExtract(txt, "mr", 192);
    }
  };

  const handleTrackLookup = async (e) => {
    e.preventDefault();
    if (!trackId.trim()) return;
    setTrackMsg("");
    try {
      const data = await api.getGrievance(trackId.trim());
      setTrackedGrievance(data.grievance);
    } catch (err) {
      setTrackedGrievance(null);
      setTrackMsg(err.message);
    }
  };

  const handleRaiseDispute = async () => {
    if (!trackedGrievance || !disputeReason.trim()) return;
    setTrackMsg("");
    try {
      const data = await api.disputeGrievance(trackedGrievance.grievance_id, {
        reason: disputeReason,
        citizen_label: "Citizen",
      });
      setTrackedGrievance(data.grievance);
      setDisputeReason("");
      setTrackMsg(
        `Dispute logged (DISPUTED_REOPENED). Escalation work-order ${data.escalation_work_order.work_order_id} dispatched.`
      );
      onSubmitted?.();
    } catch (err) {
      setTrackMsg(err.message);
    }
  };

  const isSensitiveDraft = Boolean(
    draftResult?.policy_preview?.sensitive ||
      draftResult?.policy_preview?.identity_hiding
  );

  return (
    <div className="space-y-6">
      {/* Clean Page Heading directly on #F6F8F5 canvas */}
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: EASE_SMOOTH }}
        className="flex flex-col gap-3 pb-1 sm:flex-row sm:items-end sm:justify-between"
      >
        <div>
          <h2 className="font-display text-2xl font-extrabold tracking-[-0.02em] text-[#36415A] sm:text-3xl">
            File a Complaint
          </h2>
          <p className="mt-1 text-sm text-[#36415A]/75">
            Write or speak in Marathi, Hindi, or English.
          </p>
        </div>

        <span className="self-start rounded-full border border-[#78BAC6] bg-[#9ED3DC]/45 px-3.5 py-1.5 text-xs font-semibold text-[#36415A] shadow-2xs sm:self-auto">
          मराठी · हिन्दी · EN
        </span>
      </motion.div>

      {/* Balanced 12-Col Grid */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left: Complaint Form + VelourBolster + Confirmation Gate + Receipt */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          <section className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#36415A]/[0.12] pb-4">
              <h3 className="font-display text-base font-semibold tracking-normal text-[#36415A]">
                Complaint Details
              </h3>

              <div className="relative">
                <select
                  aria-label="Complaint Language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="appearance-none rounded-lg border-[1.5px] border-[#36415A]/40 bg-[#FCFEFE] py-1.5 pl-3 pr-8 text-xs font-semibold text-[#36415A] hover:border-[#36415A]/70 focus:border-[#36415A] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
                >
                  <option value="auto">Auto Detect (MR / HI / EN)</option>
                  <option value="mr">मराठी (Marathi)</option>
                  <option value="hi">हिन्दी (Hindi)</option>
                  <option value="en">English</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#36415A]/70" />
              </div>
            </div>

            {/* Sample Complaints */}
            <div className="mt-4">
              <div className="mt-1 mb-3 text-xs font-semibold text-[#36415A]/80">
                Try a sample complaint
              </div>
              <motion.div
                variants={STAGGER_CONTAINER}
                initial="hidden"
                animate="visible"
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
              >
                <motion.button
                  variants={STAGGER_ITEM}
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.985 }}
                  transition={{ duration: 0.15, ease: EASE_SMOOTH }}
                  type="button"
                  onClick={() => applyDemoPreset("routine")}
                  className={`flex items-center gap-2.5 rounded-xl border-[1.5px] px-3.5 py-2.5 text-left text-xs font-semibold transition-colors duration-150 ${
                    activeDemoPreset === "routine"
                      ? "border-[#15803D] bg-[#15803D] text-white shadow-sm"
                      : "border-emerald-400 bg-emerald-50/90 text-emerald-950 shadow-[0_1px_2px_rgba(15,23,42,0.05)] hover:border-emerald-500 hover:bg-emerald-100"
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      activeDemoPreset === "routine" ? "bg-emerald-200" : "bg-[#15803D]"
                    }`}
                  />
                  <span>1. Routine Case</span>
                </motion.button>

                <motion.button
                  variants={STAGGER_ITEM}
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.985 }}
                  transition={{ duration: 0.15, ease: EASE_SMOOTH }}
                  type="button"
                  onClick={() => applyDemoPreset("sensitive")}
                  className={`flex items-center gap-2.5 rounded-xl border-[1.5px] px-3.5 py-2.5 text-left text-xs font-semibold transition-colors duration-150 ${
                    activeDemoPreset === "sensitive"
                      ? "border-[#BE123C] bg-[#BE123C] text-white shadow-sm"
                      : "border-rose-400 bg-rose-50/90 text-rose-950 shadow-[0_1px_2px_rgba(15,23,42,0.05)] hover:border-rose-500 hover:bg-rose-100"
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      activeDemoPreset === "sensitive" ? "bg-rose-200" : "bg-[#BE123C]"
                    }`}
                  />
                  <span>2. Sensitive &amp; Masked</span>
                </motion.button>

                <motion.button
                  variants={STAGGER_ITEM}
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.985 }}
                  transition={{ duration: 0.15, ease: EASE_SMOOTH }}
                  type="button"
                  onClick={() => applyDemoPreset("sla_dup")}
                  className={`flex items-center gap-2.5 rounded-xl border-[1.5px] px-3.5 py-2.5 text-left text-xs font-semibold transition-colors duration-150 ${
                    activeDemoPreset === "sla_dup"
                      ? "border-[#B45309] bg-[#B45309] text-white shadow-sm"
                      : "border-amber-400 bg-amber-50/90 text-amber-950 shadow-[0_1px_2px_rgba(15,23,42,0.05)] hover:border-amber-500 hover:bg-amber-100"
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      activeDemoPreset === "sla_dup" ? "bg-amber-200" : "bg-[#B45309]"
                    }`}
                  />
                  <span>3. Marathi SLA Alert</span>
                </motion.button>
              </motion.div>
            </div>

            <div className="mt-4 space-y-4">
              {/* Airy Textarea + Floating Mic */}
              <div className="relative">
                <textarea
                  rows={7}
                  value={complaintText}
                  onChange={(e) => {
                    setComplaintText(e.target.value);
                    if (!e.target.value.trim()) setActiveDemoPreset(null);
                  }}
                  placeholder="Describe your issue in Marathi, Hindi, or English (e.g., 'वजिराबाद, नांदेड येथे ३ दिवसांपासून पाणी पुरवठा बंद आहे')..."
                  className="min-h-[220px] w-full rounded-xl border-[1.5px] border-[#36415A]/45 bg-[#FCFEFE] p-4 pr-14 text-sm leading-relaxed text-[#36415A] placeholder:text-[#36415A]/50 hover:border-[#36415A]/70 focus:border-[#2A835F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
                />
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  type="button"
                  onClick={toggleVoiceInput}
                  title="Voice Input (Web Speech API)"
                  aria-label="Toggle Voice Input"
                  className={`absolute bottom-3.5 right-3.5 rounded-xl border p-2.5 shadow-sm transition-colors duration-150 ${
                    listening
                      ? "animate-pulse border-[#BE123C] bg-[#BE123C] text-white"
                      : "border-[#36415A]/[0.16] bg-white text-[#36415A] hover:border-[#9ED3DC] hover:bg-[#9ED3DC]/25"
                  }`}
                >
                  {listening ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </motion.button>
              </div>

              {error && (
                <div className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-[#BE123C]">
                  {error}
                </div>
              )}

              {/* Balanced Bottom Action Bar: Plump 310x98 Forest Emerald VelourBolster + Collapsed Demo Controls */}
              <div className="pt-1">
                <div className="flex flex-col gap-4 pt-2 pb-1 sm:flex-row sm:items-center sm:justify-between">
                  <div
                    className="flex justify-center overflow-visible sm:justify-start"
                    style={{ background: "transparent", border: "none", boxShadow: "none" }}
                  >
                    <VelourBolster
                      text={extracting ? "ANALYZING..." : "REVIEW & SUBMIT"}
                      fabric="#2A835F"
                      textColor="#FFFFFF"
                      width={310}
                      height={98}
                      radius={48}
                      loading={extracting}
                      disabled={extracting}
                      onClick={() => handleExtract()}
                    />
                  </div>

                  <div className="flex flex-col items-start gap-1.5 sm:items-end">
                    <button
                      type="button"
                      onClick={() => setShowDemoControls((v) => !v)}
                      aria-expanded={showDemoControls}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#36415A]/75 transition-colors duration-150 hover:text-[#36415A]"
                    >
                      <ChevronRight
                        className={`h-3.5 w-3.5 transition-transform duration-150 ${
                          showDemoControls ? "rotate-90" : ""
                        }`}
                      />
                      <span>Demo Controls</span>
                      {Number(simulatedHoursAgo) > 0 && (
                        <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#B45309]">
                          {simulatedHoursAgo}h
                        </span>
                      )}
                    </button>
                    <span className="text-xs font-medium text-[#36415A]/60">
                      Reviewed before final filing
                    </span>
                  </div>
                </div>

                <AnimatePresence initial={false}>
                  {showDemoControls && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16, ease: EASE_SMOOTH }}
                      className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#36415A]/[0.14] bg-[#F7FAFB] px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <Clock className="h-3.5 w-3.5 text-[#B45309]" />
                        <label
                          htmlFor="demo-age-hours"
                          className="text-xs font-semibold text-[#36415A]"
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
                                    : "border-[#36415A] bg-[#36415A] text-white shadow-2xs"
                                  : "border-[#36415A]/[0.16] bg-white text-[#36415A] hover:border-[#9ED3DC] hover:bg-[#9ED3DC]/20"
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
                          className="ml-1 w-16 rounded-md border border-[#36415A]/[0.16] bg-white px-2 py-1 text-center font-mono text-xs font-semibold tabular-nums text-[#36415A] focus:border-[#36415A] focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/75"
                        />
                        <span className="text-[11px] font-medium text-[#36415A]/70">hrs</span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </section>

          {/* Stage 2: Confirmation Gate */}
          <AnimatePresence>
            {draftResult && (
              <motion.form
                key="confirmation-gate"
                initial={{ opacity: 0, y: 14, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8 }}
                transition={SPRING_GENTLE}
                onSubmit={handleConfirmSubmit}
                className={`overflow-hidden rounded-2xl border bg-white shadow-[0_12px_32px_-12px_rgba(54,65,90,0.18)] ${
                  isSensitiveDraft ? "border-rose-400" : "border-[#9ED3DC]"
                }`}
              >
                <div
                  className={`flex flex-wrap items-start justify-between gap-3 px-6 py-4 text-white ${
                    isSensitiveDraft ? "bg-[#BE123C]" : "bg-[#36415A]"
                  }`}
                >
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-white/90">
                      Review Before Submitting
                    </span>
                    <h3 className="mt-1 font-display text-sm font-semibold leading-snug text-white">
                      {draftResult.draft.confirmation_prompt}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span className="rounded border border-white/25 bg-white/15 px-2 py-0.5 font-semibold uppercase text-white">
                      {draftResult.draft.original_language}
                    </span>
                    <span className="rounded border border-white/25 bg-white/15 px-2 py-0.5 font-bold text-white">
                      {(draftResult.draft.confidence * 100).toFixed(0)}% conf
                    </span>
                  </div>
                </div>

                <div className="space-y-4 p-6">
                  {isSensitiveDraft && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-[#BE123C]">
                      <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <span className="font-bold">
                          Privacy Protection Active:
                        </span>{" "}
                        Personal identifiers and locality are masked from public records, and a human review officer will handle this case.
                      </div>
                    </div>
                  )}

                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block text-[11px] font-semibold text-slate-700">
                        Summary (Editable)
                      </label>
                      <textarea
                        rows={2}
                        value={confirmedSummary}
                        onChange={(e) => setConfirmedSummary(e.target.value)}
                        className={civicInputClass}
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-[11px] font-semibold text-slate-700">
                        Category
                      </label>
                      <select
                        value={confirmedCatId}
                        onChange={(e) => setConfirmedCatId(e.target.value)}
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
                      <label className="mb-1.5 block text-[11px] font-semibold text-slate-700">
                        Urgency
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
                      <label className="mb-1.5 block text-[11px] font-semibold text-slate-700">
                        Taluka (Nanded District)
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
                      <label className="mb-1.5 block text-[11px] font-semibold text-slate-700">
                        Locality / Ward
                      </label>
                      <input
                        type="text"
                        value={confirmedLocality}
                        onChange={(e) => setConfirmedLocality(e.target.value)}
                        className={civicInputClass}
                      />
                    </div>
                  </div>

                  {draftResult.draft.missing_details?.length > 0 && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-[#B45309]">
                      <span className="font-bold">
                        Helpful Details:
                      </span>{" "}
                      {draftResult.draft.missing_details.join(" | ")}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#36415A]/[0.12] pt-4">
                    <DisplacementButton
                      type="button"
                      variant="secondary"
                      onClick={() => setDraftResult(null)}
                    >
                      Edit Input
                    </DisplacementButton>
                    <DisplacementButton
                      type="submit"
                      variant="emerald"
                      disabled={submitting}
                    >
                      {submitting ? (
                        <KineticLoader label="Submitting Complaint" />
                      ) : (
                        <>
                          <Send className="h-3.5 w-3.5" />
                          Confirm &amp; Submit Grievance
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
                className="rounded-2xl border border-[#2A835F]/40 bg-white p-6 shadow-[0_2px_12px_rgba(42,131,95,0.10)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#36415A]/[0.12] pb-3.5">
                  <div className="flex flex-wrap items-center gap-2.5 text-[#2A835F]">
                    <CheckCircle2 className="h-5 w-5" />
                    <span className="font-mono text-sm font-bold tabular-nums">
                      {submittedResult.grievance.grievance_id}
                    </span>
                    {(() => {
                      const lc = (
                        submittedResult.lifecycle_state ||
                        submittedResult.grievance?.status ||
                        "QUEUED"
                      ).toUpperCase();
                      const pillLabel =
                        lc === "QUEUED" || lc === "RECEIVED"
                          ? "Queued"
                          : lc === "PROCESSING" || lc === "FAILED_RETRYING"
                          ? "Analyzing"
                          : lc === "AUTO_RESOLVED"
                          ? "Auto Resolved"
                          : lc === "DEAD_LETTER"
                          ? "Manual Escalation"
                          : "Assigned / Under Review";
                      const isSettled = Boolean(submittedResult.is_terminal);
                      const pillStyle =
                        lc === "DEAD_LETTER"
                          ? "border-rose-300 bg-rose-50 text-[#BE123C]"
                          : isSettled
                          ? "border-[#2A835F]/40 bg-emerald-50 text-[#2A835F]"
                          : "border-[#78BAC6] bg-[#9ED3DC]/40 text-[#36415A]";
                      return (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${pillStyle}`}
                        >
                          {!isSettled && (
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#36415A]" />
                          )}
                          {pillLabel}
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
                        className="inline-flex items-center gap-1 rounded-lg border border-[#36415A]/[0.16] bg-[#F7FAFB] px-2.5 py-1.5 text-xs font-semibold text-[#36415A] transition-colors duration-150 hover:border-[#9ED3DC] hover:bg-white"
                      >
                        Trace Link <ArrowUpRight className="h-3.5 w-3.5 text-[#2A835F]" />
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
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-[#78BAC6] bg-[#9ED3DC]/25 px-3.5 py-2.5 text-xs font-medium text-[#36415A]">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-[#36415A]" />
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

                <p className="mt-3 rounded-xl border border-[#36415A]/[0.14] bg-[#F7FAFB] p-3.5 text-xs leading-relaxed text-[#36415A]">
                  {submittedResult.grievance.ai_summary}
                </p>

                <div className="mt-4 grid gap-2.5 text-xs sm:grid-cols-4">
                  <div className="rounded-xl border border-[#36415A]/[0.14] bg-[#F7FAFB] p-3">
                    <div className="text-[11px] font-medium text-[#36415A]/70">
                      Status
                    </div>
                    <div className="mt-1.5">
                      <StatusBadge status={submittedResult.grievance.status} />
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#36415A]/[0.14] bg-[#F7FAFB] p-3">
                    <div className="text-[11px] font-medium text-[#36415A]/70">
                      Priority
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold tabular-nums text-[#36415A]">
                      {submittedResult.grievance.priority_score} / 10
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#36415A]/[0.14] bg-[#F7FAFB] p-3">
                    <div className="text-[11px] font-medium text-[#36415A]/70">
                      Department
                    </div>
                    <div className="mt-1 font-semibold text-[#36415A]">
                      {submittedResult.grievance.department_name}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#36415A]/[0.14] bg-[#F7FAFB] p-3">
                    <div className="text-[11px] font-medium text-[#36415A]/70">
                      SLA Status
                    </div>
                    <div
                      className={`mt-1 font-mono font-bold tabular-nums ${
                        submittedResult.grievance.sla_breach_risk
                          ? "text-[#B45309]"
                          : "text-[#2A835F]"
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
        </div>

        {/* Right Sticky Column: Track Grievance + Friendly 4-Step How It Works */}
        <div className="flex flex-col gap-6 lg:sticky lg:top-24 lg:col-span-5">
          <section className={cardClass}>
            <div className="flex items-center gap-2.5 border-b border-[#36415A]/[0.12] pb-4">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#9ED3DC]/45 text-[#36415A]">
                <FileSearch className="h-4 w-4" />
              </div>
              <div>
                <h3 className="font-display text-base font-semibold tracking-normal text-[#36415A]">
                  Track Grievance
                </h3>
                <p className="text-xs text-[#36415A]/75">
                  Check your complaint status or reopen an issue.
                </p>
              </div>
            </div>

            <form onSubmit={handleTrackLookup} className="mt-4 flex gap-2.5">
              <input
                type="text"
                value={trackId}
                onChange={(e) => setTrackId(e.target.value)}
                placeholder="GRV-2026-XXXXXX"
                className="flex-1 rounded-lg border-[1.5px] border-[#36415A]/45 bg-[#FCFEFE] px-3.5 py-2.5 font-mono text-xs tabular-nums text-[#36415A] placeholder:text-[#36415A]/50 hover:border-[#36415A]/70 focus:border-[#36415A] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
              />
              <DisplacementButton type="submit" variant="primary" className="px-4">
                Track
              </DisplacementButton>
            </form>

            {trackMsg && (
              <div className="mt-3 rounded-lg border border-[#36415A]/[0.14] bg-[#F7FAFB] px-3 py-2 text-xs font-semibold text-[#36415A]">
                {trackMsg}
              </div>
            )}

            {trackedGrievance ? (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                className="mt-4 space-y-3 rounded-xl border border-[#36415A]/[0.14] bg-[#F7FAFB] p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#36415A]/[0.12] pb-2.5">
                  <span className="font-mono text-sm font-bold tabular-nums text-[#36415A]">
                    {trackedGrievance.grievance_id}
                  </span>
                  <StatusBadge status={trackedGrievance.status} />
                </div>

                <div className="space-y-1.5 text-[#36415A]/80">
                  <div>
                    <span className="font-semibold text-[#36415A]">Category:</span>{" "}
                    {trackedGrievance.category} — {trackedGrievance.subcategory}
                  </div>
                  <div>
                    <span className="font-semibold text-[#36415A]">Location:</span>{" "}
                    {trackedGrievance.broad_location_locality},{" "}
                    {trackedGrievance.broad_location_taluka}
                  </div>
                  <div>
                    <span className="font-semibold text-[#36415A]">Update:</span>{" "}
                    {trackedGrievance.policy_gate_reason}
                  </div>
                </div>

                {trackedGrievance.resolution_text && (
                  <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-2.5 text-[#2A835F]">
                    <span className="font-bold">Resolution:</span>{" "}
                    {trackedGrievance.resolution_text}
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

                <div className="border-t border-[#36415A]/[0.12] pt-3">
                  <label className="mb-1.5 block font-semibold text-[#36415A]">
                    Not satisfied? Reopen this issue
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      placeholder="Explain why you want to reopen..."
                      className="flex-1 rounded-lg border border-[#36415A]/[0.16] bg-white px-2.5 py-1.5 text-xs text-[#36415A] placeholder:text-[#36415A]/45 focus:border-[#BE123C] focus:outline-none"
                    />
                    <DisplacementButton
                      type="button"
                      variant="danger"
                      onClick={handleRaiseDispute}
                    >
                      Reopen
                    </DisplacementButton>
                  </div>
                </div>
              </motion.div>
            ) : (
              <div className="mt-4 rounded-xl border-[1.5px] border-dashed border-[#36415A]/45 bg-[#F2F7F9] p-5 text-center text-xs leading-relaxed text-[#36415A]/80">
                Enter your{" "}
                <span className="font-mono font-semibold text-[#36415A]">
                  GRV-2026-…
                </span>{" "}
                reference ID above to view live status.
              </div>
            )}
          </section>

          {/* Friendly 4-Step Vertical How It Works Card */}
          <section className={cardClass}>
            <div className="border-b border-[#36415A]/[0.12] pb-3.5">
              <h4 className="font-display text-base font-semibold tracking-normal text-[#36415A]">
                How it works
              </h4>
            </div>

            <ol className="mt-4 space-y-2.5">
              {HOW_IT_WORKS_STEPS.map((item, idx) => {
                const isActive = idx === activeHowItWorksStep;
                const isDone = idx < activeHowItWorksStep;
                return (
                  <li
                    key={item.step}
                    className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors duration-150 ${
                      isActive
                        ? "border-[#78BAC6] bg-[#9ED3DC]/35"
                        : "border-[#36415A]/[0.12] bg-[#F7FAFB]"
                    }`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold tabular-nums ${
                        isActive
                          ? "bg-[#36415A] text-white"
                          : isDone
                          ? "bg-[#2A835F] text-white"
                          : "border border-[#36415A]/[0.18] bg-white text-[#36415A]"
                      }`}
                    >
                      {item.step}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#36415A]">
                        {item.title}
                      </div>
                      <div className="mt-0.5 text-xs text-[#36415A]/75">
                        {item.desc}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
