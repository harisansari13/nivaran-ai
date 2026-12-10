import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileSearch,
  Layers,
  Lock,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { api } from "../api";
import {
  CIVIC_EASE,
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

const lightInputClass =
  "w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20";

const TIME_WARP_CHIPS = [
  { label: "Live · 0h", hours: 0 },
  { label: "24h", hours: 24 },
  { label: "48h", hours: 48 },
  { label: "96h Breach", hours: 96 },
];

const PIPELINE_NODES = [
  { step: "01", title: "Intake", role: "MR / HI / EN text & voice" },
  { step: "02", title: "RAG", role: "Top-5 precedents · 7d dedup" },
  { step: "03", title: "Policy Gate", role: "Zero auto-close on sensitive" },
  { step: "04", title: "SLA", role: "Historical duration vs SLA" },
  { step: "05", title: "Action", role: "Work-orders & Langfuse trace" },
];

const bentoContainerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.04 },
  },
};

const bentoItemVariants = {
  hidden: { opacity: 0, y: 8 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.24, ease: CIVIC_EASE },
  },
};

const cardClass =
  "rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(15,23,42,0.08)]";

export default function CitizenPortal({
  categories,
  onSubmitted,
  onOpenTrace,
}) {
  const [language, setLanguage] = useState("auto");
  const [complaintText, setComplaintText] = useState("");
  const [simulatedHoursAgo, setSimulatedHoursAgo] = useState(0);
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

  const [trackId, setTrackId] = useState("");
  const [trackedGrievance, setTrackedGrievance] = useState(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [trackMsg, setTrackMsg] = useState("");
  const [activePipelineNode, setActivePipelineNode] = useState(0);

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
      setConfirmedCatId(data.draft.suggested_category_id);
      setConfirmedTaluka(data.draft.broad_location_taluka);
      setConfirmedLocality(data.draft.broad_location_locality);
      setConfirmedUrgency(data.draft.urgency);
      setConfirmedSummary(data.draft.ai_summary);
    } catch (err) {
      setError(err.message);
    } finally {
      setExtracting(false);
    }
  };

  const handleConfirmSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const data = await api.submitGrievance({
        complaint_text: complaintText,
        original_language: language,
        confirmed_category_id: confirmedCatId,
        confirmed_taluka: confirmedTaluka,
        confirmed_locality: confirmedLocality,
        confirmed_urgency: confirmedUrgency,
        confirmed_summary: confirmedSummary,
        simulated_hours_ago: Number(simulatedHoursAgo) || 0,
      });
      setSubmittedResult(data);
      setDraftResult(null);
      setTrackId(data.grievance.grievance_id);
      setTrackedGrievance(data.grievance);
      onSubmitted?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const applyDemoPreset = (preset) => {
    setSubmittedResult(null);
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

  return (
    <div className="space-y-6">
      {/* Compact Editorial Header + Live Stat Strip */}
      <div className="flex flex-col gap-4 border-b border-slate-200/90 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-700">
            01 / CITIZEN REDRESSAL DESK · NANDED DISTRICT
          </span>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-[-0.015em] text-slate-900 sm:text-3xl">
            Submit &amp; Track Civic Grievances
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
            Speak or write in Marathi, Hindi, or English. Every complaint passes a mandatory citizen confirmation gate before entering the 5-agent LangGraph pipeline.
          </p>
        </div>

        <div className="inline-flex shrink-0 items-center gap-3 self-start rounded-full border border-slate-200 bg-white px-4 py-2 font-mono text-[11px] text-slate-700 shadow-2xs lg:self-end">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />5 Agents Online
          </span>
          <span className="text-slate-300">·</span>
          <span>MR / HI / EN</span>
          <span className="text-slate-300">·</span>
          <span className="font-semibold text-sky-800">Zero Silent Drops</span>
        </div>
      </div>

      {/* Full-Width 12-Col Equal-Height Grid */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        {/* Left: Conversational Multilingual Intake */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          <section className={`flex flex-1 flex-col justify-between ${cardClass}`}>
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-200 bg-sky-50 text-sky-700">
                    <Bot className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-semibold tracking-[-0.015em] text-slate-900">
                      Conversational Multilingual Intake
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Stage 1 · Structured extraction &amp; policy preview
                    </p>
                  </div>
                </div>

                <div className="relative">
                  <select
                    aria-label="Complaint Language"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="appearance-none rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-3 pr-8 text-xs font-semibold text-slate-800 hover:border-slate-300 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  >
                    <option value="auto">Auto Detect (MR / HI / EN)</option>
                    <option value="mr">मराठी (Marathi)</option>
                    <option value="hi">हिन्दी (Hindi)</option>
                    <option value="en">English</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                </div>
              </div>

              {/* 3-Column Equal-Height Scenario Bento Row (Mount Stagger) */}
              <div className="mt-4">
                <div className="mb-2.5 flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                  <Sparkles className="h-3 w-3 text-emerald-700" />
                  Demo Scenario Presets (1-Click Load)
                </div>
                <motion.div
                  variants={bentoContainerVariants}
                  initial="hidden"
                  animate="visible"
                  className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                >
                  <motion.button
                    variants={bentoItemVariants}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.985 }}
                    type="button"
                    onClick={() => applyDemoPreset("routine")}
                    className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-50/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="h-2 w-2 rounded-full bg-emerald-600" />
                      <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-emerald-800">
                        Auto-Route
                      </span>
                    </div>
                    <div className="mt-2.5 text-xs font-semibold tracking-normal text-slate-900">
                      1. Routine Automated
                    </div>
                  </motion.button>

                  <motion.button
                    variants={bentoItemVariants}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.985 }}
                    type="button"
                    onClick={() => applyDemoPreset("sensitive")}
                    className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-left transition-colors hover:border-rose-300 hover:bg-rose-50/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="h-2 w-2 rounded-full bg-rose-600" />
                      <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-rose-800">
                        PII Redact
                      </span>
                    </div>
                    <div className="mt-2.5 text-xs font-semibold tracking-normal text-slate-900">
                      2. Sensitive &amp; Masked
                    </div>
                  </motion.button>

                  <motion.button
                    variants={bentoItemVariants}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.985 }}
                    type="button"
                    onClick={() => applyDemoPreset("sla_dup")}
                    className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-left transition-colors hover:border-amber-300 hover:bg-amber-50/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="h-2 w-2 rounded-full bg-amber-500" />
                      <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-amber-800">
                        Marathi + SLA
                      </span>
                    </div>
                    <div className="mt-2.5 text-xs font-semibold tracking-normal text-slate-900">
                      3. Duplicate / SLA
                    </div>
                  </motion.button>
                </motion.div>
              </div>
            </div>

            <div className="mt-4 flex flex-1 flex-col justify-between space-y-4">
              {/* Light Textarea + Floating Mic */}
              <div className="relative flex-1">
                <textarea
                  rows={6}
                  value={complaintText}
                  onChange={(e) => setComplaintText(e.target.value)}
                  placeholder="Describe your issue in Marathi, Hindi, or English (e.g., 'वजिराबाद, नांदेड येथे ३ दिवसांपासून पाणी पुरवठा बंद आहे')..."
                  className="h-full min-h-[190px] w-full rounded-xl border border-slate-200 bg-slate-50 p-4 pr-14 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  title="Voice Input (Web Speech API)"
                  aria-label="Toggle Voice Input"
                  className={`absolute bottom-3.5 right-3.5 rounded-xl border p-2.5 shadow-sm transition ${
                    listening
                      ? "animate-pulse border-rose-600 bg-rose-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-emerald-600 hover:text-emerald-700"
                  }`}
                >
                  {listening ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
              </div>

              <div className="space-y-3.5">
                {/* Interactive SLA Time-Warp Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    <Clock className="h-3.5 w-3.5 text-amber-600" />
                    <label
                      htmlFor="demo-age-hours"
                      className="font-mono text-[11px] font-medium text-slate-700"
                    >
                      SLA Time-Warp (Demo Age):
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
                          className={`rounded-md border px-2 py-1 font-mono text-[10px] font-semibold tabular-nums transition ${
                            active
                              ? chip.hours >= 96
                                ? "border-amber-300 bg-amber-50 text-amber-900"
                                : "border-emerald-300 bg-emerald-50 text-emerald-900"
                              : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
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
                      className="ml-1 w-20 rounded-md border border-slate-200 bg-white px-2 py-1 text-center font-mono text-xs font-semibold tabular-nums text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                    <span className="font-mono text-[10px] text-slate-500">hrs</span>
                  </div>
                </div>

                {error && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
                    {error}
                  </div>
                )}

                <DisplacementButton
                  type="button"
                  variant="primary"
                  onClick={() => handleExtract()}
                  disabled={extracting}
                  className="w-full py-3 text-xs font-semibold tracking-[-0.01em]"
                >
                  {extracting ? (
                    <KineticLoader label="Extracting Draft (Intake Node)" />
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      Extract Draft &amp; Run Confirmation Gate
                    </>
                  )}
                </DisplacementButton>
              </div>
            </div>
          </section>

          {/* Animated Stage 2: Citizen Confirmation Gate */}
          <AnimatePresence>
            {draftResult && (
              <motion.form
                key="confirmation-gate"
                initial={{ opacity: 0, y: 12, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.99 }}
                transition={{ type: "spring", stiffness: 360, damping: 30 }}
                onSubmit={handleConfirmSubmit}
                className="overflow-hidden rounded-2xl border border-emerald-300 bg-white shadow-lg"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-emerald-200/80 bg-emerald-50/70 px-6 py-4">
                  <div>
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-800">
                      Stage 2 · Citizen Confirmation Gate
                    </span>
                    <h3 className="mt-1 font-display text-sm font-semibold leading-snug tracking-[-0.01em] text-slate-900">
                      {draftResult.draft.confirmation_prompt}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 uppercase text-sky-800">
                      {draftResult.draft.original_language}
                    </span>
                    <span className="rounded border border-emerald-200 bg-white px-2 py-0.5 font-semibold text-emerald-800">
                      {(draftResult.draft.confidence * 100).toFixed(0)}% conf
                    </span>
                  </div>
                </div>

                <div className="space-y-4 p-6">
                  {draftResult.policy_preview?.sensitive && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900">
                      <Lock className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                      <div>
                        <span className="font-bold">
                          Sensitive &amp; Identity-Hiding Guardrail Active:
                        </span>{" "}
                        Personal identifiers and locality are masked from public and dashboard records, and this case is locked to mandatory human review.
                      </div>
                    </div>
                  )}

                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        AI Extracted Summary (Editable)
                      </label>
                      <textarea
                        rows={2}
                        value={confirmedSummary}
                        onChange={(e) => setConfirmedSummary(e.target.value)}
                        className={lightInputClass}
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Category Master
                      </label>
                      <select
                        value={confirmedCatId}
                        onChange={(e) => setConfirmedCatId(e.target.value)}
                        className={lightInputClass}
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
                      <label className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Urgency
                      </label>
                      <select
                        value={confirmedUrgency}
                        onChange={(e) => setConfirmedUrgency(e.target.value)}
                        className={lightInputClass}
                      >
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                        <option value="Critical">Critical</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Broad Taluka (Nanded District)
                      </label>
                      <select
                        value={confirmedTaluka}
                        onChange={(e) => setConfirmedTaluka(e.target.value)}
                        className={lightInputClass}
                      >
                        {TALUKAS.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Broad Locality / Ward
                      </label>
                      <input
                        type="text"
                        value={confirmedLocality}
                        onChange={(e) => setConfirmedLocality(e.target.value)}
                        className={lightInputClass}
                      />
                    </div>
                  </div>

                  {draftResult.draft.missing_details?.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                      <span className="font-bold">
                        Follow-Up Details Requested:
                      </span>{" "}
                      {draftResult.draft.missing_details.join(" | ")}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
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
                        <KineticLoader label="Running 5-Agent LangGraph" />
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
                transition={{ duration: 0.22, ease: CIVIC_EASE }}
                className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                  <div className="flex items-center gap-2 text-emerald-800">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    <span className="font-mono text-sm font-bold tabular-nums">
                      Ticket Registered · {submittedResult.grievance.grievance_id}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {submittedResult.langfuse_trace_url && (
                      <a
                        href={submittedResult.langfuse_trace_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                      >
                        Langfuse URL <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                    )}
                    <DisplacementButton
                      type="button"
                      variant="primary"
                      onClick={() =>
                        onOpenTrace(submittedResult.grievance.grievance_id)
                      }
                    >
                      Inspect 5-Agent Trace
                    </DisplacementButton>
                  </div>
                </div>

                <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                  {submittedResult.grievance.ai_summary}
                </p>

                <div className="mt-4 grid gap-2.5 text-xs sm:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                      Status
                    </div>
                    <div className="mt-1.5">
                      <StatusBadge status={submittedResult.grievance.status} />
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                      Priority Score
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">
                      {submittedResult.grievance.priority_score} / 10
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                      Department
                    </div>
                    <div className="mt-1 font-semibold text-slate-900">
                      {submittedResult.grievance.department_name}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                      SLA Monitor
                    </div>
                    <div className="mt-1 font-mono font-bold tabular-nums text-amber-800">
                      {submittedResult.grievance.sla_breach_risk
                        ? "BREACH RISK"
                        : "ON TRACK"}{" "}
                      ({submittedResult.grievance.sla_days}d demo)
                    </div>
                  </div>
                </div>
              </motion.section>
            )}
          </AnimatePresence>
        </div>

        {/* Right: Track Status + Interactive 5-Agent LangGraph Architecture */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          <section className={cardClass}>
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">
                <FileSearch className="h-4.5 w-4.5" />
              </div>
              <div>
                <h3 className="font-display text-sm font-semibold tracking-[-0.015em] text-slate-900">
                  Track Status &amp; Citizen Dispute Loop
                </h3>
                <p className="text-[11px] text-slate-500">
                  Every ticket retains its own ID; disputes escalate to HUMAN_REVIEW
                </p>
              </div>
            </div>

            <form onSubmit={handleTrackLookup} className="mt-4 flex gap-2">
              <input
                type="text"
                value={trackId}
                onChange={(e) => setTrackId(e.target.value)}
                placeholder="GRV-2026-XXXXXX"
                className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
              <DisplacementButton type="submit" variant="primary">
                Track
              </DisplacementButton>
            </form>

            {trackMsg && (
              <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900">
                {trackMsg}
              </div>
            )}

            {trackedGrievance ? (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: CIVIC_EASE }}
                className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                  <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                    {trackedGrievance.grievance_id}
                  </span>
                  <StatusBadge status={trackedGrievance.status} />
                </div>

                <div className="space-y-1.5 text-slate-700">
                  <div>
                    <span className="font-semibold text-slate-900">Category:</span>{" "}
                    {trackedGrievance.category} — {trackedGrievance.subcategory}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900">Location:</span>{" "}
                    {trackedGrievance.broad_location_locality},{" "}
                    {trackedGrievance.broad_location_taluka}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900">Policy Gate:</span>{" "}
                    {trackedGrievance.policy_gate_reason}
                  </div>
                </div>

                {trackedGrievance.resolution_text && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-900">
                    <span className="font-bold">Resolution:</span>{" "}
                    {trackedGrievance.resolution_text}
                  </div>
                )}

                <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>
                    SLA:{" "}
                    <b>
                      {trackedGrievance.sla_breach_risk
                        ? "BREACH RISK"
                        : "ON TRACK"}
                    </b>{" "}
                    ({trackedGrievance.sla_days}d demo)
                  </span>
                </div>

                {trackedGrievance.sensitive && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-800">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600" />
                    Sensitive Case: Protected under Human-Review Guardrail
                  </div>
                )}

                <div className="border-t border-slate-200 pt-3">
                  <label className="mb-1.5 block font-semibold text-slate-800">
                    Not satisfied? File Citizen Dispute &amp; Escalation
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      placeholder="Explain why you dispute this outcome..."
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none"
                    />
                    <DisplacementButton
                      type="button"
                      variant="danger"
                      onClick={handleRaiseDispute}
                    >
                      Dispute
                    </DisplacementButton>
                  </div>
                </div>
              </motion.div>
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs leading-relaxed text-slate-500">
                Submit a grievance or enter an existing{" "}
                <span className="font-mono font-semibold text-sky-800">
                  GRV-2026-…
                </span>{" "}
                reference number to inspect live policy-gate status and file a dispute if needed.
              </div>
            )}
          </section>

          {/* Interactive 5-Agent LangGraph Architecture Card */}
          <section className={`flex flex-1 flex-col justify-between ${cardClass}`}>
            <div>
              <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-sky-700" />
                  <h4 className="font-display text-xs font-bold tracking-[-0.01em] text-slate-900">
                    5-Agent LangGraph Architecture
                  </h4>
                </div>
                <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-800">
                  Stateful DAG
                </span>
              </div>

              {/* Single Non-Wrapping 5-Step Connected Stepper */}
              <div className="relative mt-4 grid grid-cols-5 gap-1.5">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 right-4 top-3.5 h-px bg-slate-200"
                />
                {PIPELINE_NODES.map((node, idx) => {
                  const selected = activePipelineNode === idx;
                  return (
                    <button
                      key={node.step}
                      type="button"
                      onClick={() => setActivePipelineNode(idx)}
                      className={`relative z-10 flex flex-col items-center rounded-lg border px-1 py-2 text-center transition ${
                        selected
                          ? "border-emerald-300 bg-emerald-50/70 shadow-2xs"
                          : "border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-white"
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-full font-mono text-[9px] font-bold tabular-nums ${
                          selected
                            ? "bg-emerald-700 text-white"
                            : "border border-sky-200 bg-sky-50 text-sky-800"
                        }`}
                      >
                        {node.step}
                      </span>
                      <span className="mt-1.5 w-full truncate whitespace-nowrap font-mono text-[10px] font-semibold text-slate-800">
                        {node.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <dl className="mt-4 space-y-2.5 border-t border-slate-100 pt-3.5 text-[11px] leading-snug text-slate-600">
              <div className="flex justify-between gap-3">
                <dt className="font-semibold text-slate-900">01 · Multilingual Intake</dt>
                <dd className="text-right text-slate-500">MR / HI / EN text &amp; voice</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="font-semibold text-slate-900">02 · Vector RAG &amp; Cluster</dt>
                <dd className="text-right text-slate-500">Top-5 precedents · 7d dedup</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="font-semibold text-slate-900">03 · Policy Gatekeeper</dt>
                <dd className="text-right text-slate-500">Zero auto-close on sensitive</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="font-semibold text-slate-900">04–05 · SLA &amp; Action Audit</dt>
                <dd className="text-right text-slate-500">Breach alerts · Langfuse trace</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
