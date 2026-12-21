import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileSearch,
  Lock,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { api } from "../api";
import {
  EASE_SMOOTH,
  SPRING_GENTLE,
  SPRING_SNAPPY,
  STAGGER_CONTAINER,
  STAGGER_ITEM,
} from "../lib/motion";
import {
  DisplacementButton,
  KineticLoader,
  PageHeaderBanner,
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

const mistInputClass =
  "w-full rounded-lg border border-[#CBD5E1] bg-[#F4F7F6] px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20";

const TIME_WARP_CHIPS = [
  { label: "Live 0h", hours: 0 },
  { label: "24h", hours: 24 },
  { label: "48h", hours: 48 },
  { label: "96h", hours: 96 },
];

const PIPELINE_NODES = [
  { step: "01", title: "Intake", role: "MR / HI / EN" },
  { step: "02", title: "RAG", role: "5 Case Matches" },
  { step: "03", title: "Policy Gate", role: "Safety Guardrail" },
  { step: "04", title: "SLA", role: "Breach Forecast" },
  { step: "05", title: "Action", role: "Route & Audit" },
];

const cardClass =
  "rounded-2xl border border-[#CBD8D2] bg-white p-6 shadow-[0_2px_8px_rgba(15,23,42,0.05),0_10px_24px_-12px_rgba(4,120,87,0.08)]";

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
  const [manualPipelineNode, setManualPipelineNode] = useState(null);
  const [activeDemoPreset, setActiveDemoPreset] = useState(null);

  // Sync sticky Redressal Pipeline active indicator with live execution flow
  const isPipelineBusy = extracting || submitting;
  const activePipelineNode = extracting
    ? 0
    : submitting
    ? 3
    : draftResult
    ? 2
    : submittedResult || trackedGrievance
    ? 4
    : manualPipelineNode ?? 0;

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
    setManualPipelineNode(null);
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
      <PageHeaderBanner
        icon={FileSearch}
        titleLead="Submit & Track"
        titleAccent="Grievances"
        subtitle="Marathi, Hindi, or English — reviewed before submission."
        rightSlot={
          <span className="rounded-full border border-emerald-200 bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-emerald-900 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            मराठी · हिन्दी · EN
          </span>
        }
      />

      {/* Full-Width 12-Col Grid */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left: File a Grievance + Confirmation Gate + Receipt */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          <section className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#CBD8D2]/70 pb-4">
              <h3 className="font-display text-base font-semibold tracking-normal text-slate-900">
                File a Grievance
              </h3>

              <div className="relative">
                <select
                  aria-label="Complaint Language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="appearance-none rounded-lg border border-[#CBD5E1] bg-[#F4F7F6] py-1.5 pl-3 pr-8 text-xs font-semibold text-slate-800 hover:border-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                >
                  <option value="auto">Auto Detect (MR / HI / EN)</option>
                  <option value="mr">मराठी (Marathi)</option>
                  <option value="hi">हिन्दी (Hindi)</option>
                  <option value="en">English</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-600" />
              </div>
            </div>

            {/* Color-Tinted Quick Demo Cases (Mount-only stagger) */}
            <div className="mt-4">
              <div className="mt-1 mb-3 text-xs font-semibold text-slate-700">
                Quick Demo Cases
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
                      ? "border-emerald-700 bg-emerald-700 text-white shadow-sm"
                      : "border-emerald-400 bg-emerald-100/90 text-emerald-950 shadow-[0_1px_2px_rgba(15,23,42,0.06)] hover:border-emerald-500 hover:bg-emerald-200/90"
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      activeDemoPreset === "routine" ? "bg-emerald-300" : "bg-emerald-600"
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
                      ? "border-rose-600 bg-rose-600 text-white shadow-sm"
                      : "border-rose-400 bg-rose-100/90 text-rose-950 shadow-[0_1px_2px_rgba(15,23,42,0.06)] hover:border-rose-500 hover:bg-rose-200/90"
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      activeDemoPreset === "sensitive" ? "bg-rose-200" : "bg-rose-600"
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
                      ? "border-amber-600 bg-amber-600 text-white shadow-sm"
                      : "border-amber-400 bg-amber-100/95 text-amber-950 shadow-[0_1px_2px_rgba(15,23,42,0.06)] hover:border-amber-500 hover:bg-amber-200/95"
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      activeDemoPreset === "sla_dup" ? "bg-amber-200" : "bg-amber-600"
                    }`}
                  />
                  <span>3. Marathi SLA Alert</span>
                </motion.button>
              </motion.div>
            </div>

            <div className="mt-4 space-y-4">
              {/* Mist-Slate Textarea + Floating Mic */}
              <div className="relative">
                <textarea
                  rows={6}
                  value={complaintText}
                  onChange={(e) => {
                    setComplaintText(e.target.value);
                    if (!e.target.value.trim()) setActiveDemoPreset(null);
                  }}
                  placeholder="Describe your issue in Marathi, Hindi, or English (e.g., 'वजिराबाद, नांदेड येथे ३ दिवसांपासून पाणी पुरवठा बंद आहे')..."
                  className="min-h-[190px] w-full rounded-xl border border-[#CBD5E1] bg-[#F4F7F6] p-4 pr-14 text-sm leading-relaxed text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  type="button"
                  onClick={toggleVoiceInput}
                  title="Voice Input (Web Speech API)"
                  aria-label="Toggle Voice Input"
                  className={`absolute bottom-3.5 right-3.5 rounded-xl border p-2.5 shadow-sm transition-colors duration-150 ${
                    listening
                      ? "animate-pulse border-rose-600 bg-rose-600 text-white"
                      : "border-[#CBD5E1] bg-white text-slate-700 hover:border-emerald-600 hover:text-emerald-700"
                  }`}
                >
                  {listening ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </motion.button>
              </div>

              {/* Compact Demo Age Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#CBD8D2] bg-[#F4F7F6] px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-amber-600" />
                  <label
                    htmlFor="demo-age-hours"
                    className="text-xs font-semibold text-slate-800"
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
                              ? "border-amber-400 bg-amber-100 text-amber-950"
                              : "border-emerald-600 bg-emerald-700 text-white shadow-2xs"
                            : "border-[#CBD5E1] bg-white text-slate-700 hover:border-slate-400 hover:text-slate-950"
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
                    className="ml-1 w-16 rounded-md border border-[#CBD5E1] bg-white px-2 py-1 text-center font-mono text-xs font-semibold tabular-nums text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                  <span className="text-[11px] font-medium text-slate-600">hrs</span>
                </div>
              </div>

              {error && (
                <div className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-900">
                  {error}
                </div>
              )}

              <DisplacementButton
                type="button"
                variant="primary"
                onClick={() => handleExtract()}
                disabled={extracting}
                className="w-full py-3 text-xs font-semibold"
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
          </section>

          {/* Stage 2: Citizen Confirmation Gate */}
          <AnimatePresence>
            {draftResult && (
              <motion.form
                key="confirmation-gate"
                initial={{ opacity: 0, y: 14, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8 }}
                transition={SPRING_GENTLE}
                onSubmit={handleConfirmSubmit}
                className={`overflow-hidden rounded-2xl border bg-white shadow-[0_12px_32px_-12px_rgba(15,23,42,0.18)] ${
                  isSensitiveDraft ? "border-rose-400" : "border-emerald-600/50"
                }`}
              >
                <div
                  className={`flex flex-wrap items-start justify-between gap-3 px-6 py-4 text-white ${
                    isSensitiveDraft
                      ? "bg-rose-700"
                      : "bg-gradient-to-r from-[#065F46] to-[#0F766E]"
                  }`}
                >
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-white/90">
                      Citizen Confirmation Gate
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
                    <div className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-950">
                      <Lock className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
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
                      <label className="mb-1.5 block text-[11px] font-semibold text-slate-700">
                        AI Extracted Summary (Editable)
                      </label>
                      <textarea
                        rows={2}
                        value={confirmedSummary}
                        onChange={(e) => setConfirmedSummary(e.target.value)}
                        className={mistInputClass}
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-[11px] font-semibold text-slate-700">
                        Category Master
                      </label>
                      <select
                        value={confirmedCatId}
                        onChange={(e) => setConfirmedCatId(e.target.value)}
                        className={mistInputClass}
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
                        className={mistInputClass}
                      >
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                        <option value="Critical">Critical</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-[11px] font-semibold text-slate-700">
                        Broad Taluka (Nanded District)
                      </label>
                      <select
                        value={confirmedTaluka}
                        onChange={(e) => setConfirmedTaluka(e.target.value)}
                        className={mistInputClass}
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
                        Broad Locality / Ward
                      </label>
                      <input
                        type="text"
                        value={confirmedLocality}
                        onChange={(e) => setConfirmedLocality(e.target.value)}
                        className={mistInputClass}
                      />
                    </div>
                  </div>

                  {draftResult.draft.missing_details?.length > 0 && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                      <span className="font-bold">
                        Follow-Up Details Requested:
                      </span>{" "}
                      {draftResult.draft.missing_details.join(" | ")}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#CBD8D2] pt-4">
                    <DisplacementButton
                      type="button"
                      variant="slate"
                      onClick={() => setDraftResult(null)}
                    >
                      Edit Input
                    </DisplacementButton>
                    <DisplacementButton
                      type="submit"
                      variant="primary"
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
                transition={{ duration: 0.22, ease: EASE_SMOOTH }}
                className="rounded-2xl border border-emerald-300 bg-white p-6 shadow-[0_2px_12px_rgba(4,120,87,0.1)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#CBD8D2] pb-3.5">
                  <div className="flex items-center gap-2 text-emerald-900">
                    <CheckCircle2 className="h-5 w-5 text-emerald-700" />
                    <span className="font-mono text-sm font-bold tabular-nums">
                      {submittedResult.grievance.grievance_id}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {submittedResult.langfuse_trace_url && (
                      <a
                        href={submittedResult.langfuse_trace_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] bg-[#F4F7F6] px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors duration-150 hover:bg-white"
                      >
                        Langfuse URL <ArrowUpRight className="h-3.5 w-3.5 text-emerald-700" />
                      </a>
                    )}
                    <DisplacementButton
                      type="button"
                      variant="primary"
                      onClick={() =>
                        onOpenTrace(submittedResult.grievance.grievance_id, submittedResult)
                      }
                    >
                      Inspect 5-Agent Trace
                    </DisplacementButton>
                  </div>
                </div>

                <p className="mt-3 rounded-xl border border-[#CBD8D2] bg-[#F4F7F6] p-3.5 text-xs leading-relaxed text-slate-800">
                  {submittedResult.grievance.ai_summary}
                </p>

                <div className="mt-4 grid gap-2.5 text-xs sm:grid-cols-4">
                  <div className="rounded-xl border border-[#CBD8D2] bg-[#F4F7F6] p-3">
                    <div className="text-[11px] font-medium text-slate-600">
                      Status
                    </div>
                    <div className="mt-1.5">
                      <StatusBadge status={submittedResult.grievance.status} />
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#CBD8D2] bg-[#F4F7F6] p-3">
                    <div className="text-[11px] font-medium text-slate-600">
                      Priority Score
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">
                      {submittedResult.grievance.priority_score} / 10
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#CBD8D2] bg-[#F4F7F6] p-3">
                    <div className="text-[11px] font-medium text-slate-600">
                      Department
                    </div>
                    <div className="mt-1 font-semibold text-slate-900">
                      {submittedResult.grievance.department_name}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#CBD8D2] bg-[#F4F7F6] p-3">
                    <div className="text-[11px] font-medium text-slate-600">
                      SLA Monitor
                    </div>
                    <div
                      className={`mt-1 font-mono font-bold tabular-nums ${
                        submittedResult.grievance.sla_breach_risk
                          ? "text-amber-700"
                          : "text-emerald-700"
                      }`}
                    >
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

        {/* Right Sticky Column: Track Grievance + Compact Redressal Pipeline */}
        <div className="flex flex-col gap-6 lg:sticky lg:top-24 lg:col-span-5">
          <section className={cardClass}>
            <div className="flex items-center gap-2.5 border-b border-[#CBD8D2]/70 pb-4">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800">
                <FileSearch className="h-4 w-4" />
              </div>
              <h3 className="font-display text-base font-semibold tracking-normal text-slate-900">
                Track Grievance
              </h3>
            </div>

            <form onSubmit={handleTrackLookup} className="mt-4 flex gap-2.5">
              <input
                type="text"
                value={trackId}
                onChange={(e) => setTrackId(e.target.value)}
                placeholder="GRV-2026-XXXXXX"
                className="flex-1 rounded-lg border border-[#CBD5E1] bg-[#F4F7F6] px-3.5 py-2.5 font-mono text-xs tabular-nums text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
              <DisplacementButton type="submit" variant="primary" className="px-4">
                Track
              </DisplacementButton>
            </form>

            {trackMsg && (
              <div className="mt-3 rounded-lg border border-[#CBD8D2] bg-[#F4F7F6] px-3 py-2 text-xs font-semibold text-slate-800">
                {trackMsg}
              </div>
            )}

            {trackedGrievance ? (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                className="mt-4 space-y-3 rounded-xl border border-[#CBD8D2] bg-[#F4F7F6] p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD8D2] pb-2.5">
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
                  <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-2.5 text-emerald-950">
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
                  <div className="flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-900">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600" />
                    Sensitive Case: Protected under Human-Review Guardrail
                  </div>
                )}

                <div className="border-t border-[#CBD8D2] pt-3">
                  <label className="mb-1.5 block font-semibold text-slate-800">
                    Not satisfied? File Citizen Dispute &amp; Escalation
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      placeholder="Explain why you dispute this outcome..."
                      className="flex-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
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
              <div className="mt-4 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F4F7F6] p-5 text-center text-xs leading-relaxed text-slate-600">
                Enter an existing{" "}
                <span className="font-mono font-semibold text-emerald-800">
                  GRV-2026-…
                </span>{" "}
                ticket ID to inspect policy status or file a dispute.
              </div>
            )}
          </section>

          {/* Sticky 5-Step Redressal Pipeline with sliding active ring */}
          <section className={cardClass}>
            <div className="border-b border-[#CBD8D2]/70 pb-3.5">
              <h4 className="font-display text-base font-semibold tracking-normal text-slate-900">
                Redressal Pipeline
              </h4>
            </div>

            <div className="relative mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-6 right-6 top-6 hidden h-px bg-[#CBD8D2] sm:block"
              />
              {PIPELINE_NODES.map((node, idx) => {
                const selected = activePipelineNode === idx;
                return (
                  <motion.button
                    key={node.step}
                    whileTap={{ scale: 0.97 }}
                    type="button"
                    onClick={() => setManualPipelineNode(idx)}
                    className={`relative z-10 flex flex-col items-center rounded-xl border px-2 py-3 text-center transition-colors duration-150 ${
                      selected
                        ? "border-transparent text-white"
                        : "border-[#CBD5E1] bg-[#F4F8F6] text-slate-900 hover:border-emerald-500 hover:bg-white"
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="pipeline-active-ring"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 -z-10 rounded-xl border border-emerald-700 bg-emerald-700 shadow-md"
                      />
                    )}
                    <span
                      className={`relative flex h-6 w-6 items-center justify-center rounded-full font-mono text-[10px] font-bold tabular-nums ${
                        selected
                          ? "bg-white/20 text-white"
                          : "border border-[#CBD8D2] bg-white text-emerald-800"
                      }`}
                    >
                      {selected && isPipelineBusy && (
                        <span className="absolute inset-0 animate-ping rounded-full bg-white/60" />
                      )}
                      <span className="relative">{node.step}</span>
                    </span>
                    <span
                      className={`mt-2 text-xs font-semibold tracking-normal ${
                        selected ? "text-white" : "text-slate-900"
                      }`}
                    >
                      {node.title}
                    </span>
                    <span
                      className={`mt-1 text-[10px] leading-tight ${
                        selected ? "text-emerald-50" : "text-slate-600"
                      }`}
                    >
                      {node.role}
                    </span>
                  </motion.button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
