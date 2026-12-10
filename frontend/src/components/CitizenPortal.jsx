import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  ChevronDown,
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

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-[#111315] placeholder:text-zinc-400 focus:border-[#111315] focus:outline-none focus:ring-2 focus:ring-[#111315]/10";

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
      {/* Editorial Section Masthead (Unified Stacked Left Alignment) */}
      <div className="flex flex-col items-start gap-1.5 border-b border-zinc-200/80 pb-5">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
          01 / Citizen Redressal Desk · Nanded District
        </span>
        <h2 className="text-2xl font-extrabold tracking-[-0.01em] text-[#111315] sm:text-3xl">
          Submit & Track Civic Grievances
        </h2>
        <p className="max-w-2xl text-xs leading-relaxed text-zinc-600">
          Speak or write in Marathi, Hindi, or English. Every complaint passes a mandatory citizen confirmation gate before entering the 5-agent LangGraph workflow.
        </p>
      </div>

      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        {/* Left: Intake & Confirmation Gate */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          <section className="flex flex-1 flex-col justify-between rounded-2xl border border-zinc-200/90 bg-white p-6 shadow-[0_1px_3px_rgba(17,19,21,0.04)]">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-[#F3F2EE] text-[#111315]">
                    <Bot className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold tracking-normal text-[#111315]">
                      Conversational Multilingual Intake
                    </h3>
                    <p className="text-[11px] text-zinc-500">
                      Stage 1: Structured extraction & policy preview
                    </p>
                  </div>
                </div>

                <div className="relative">
                  <select
                    aria-label="Complaint Language"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="appearance-none rounded-lg border border-zinc-300 bg-[#FAF9F6] py-1.5 pl-3 pr-8 text-xs font-semibold text-[#111315] hover:border-zinc-400 focus:border-[#111315] focus:outline-none"
                  >
                    <option value="auto">Auto Detect (MR / HI / EN)</option>
                    <option value="mr">मराठी (Marathi)</option>
                    <option value="hi">हिन्दी (Hindi)</option>
                    <option value="en">English</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                </div>
              </div>

              {/* Scenario Presets (Single-Row 3-Col Grid) */}
              <div className="mt-4 rounded-xl border border-zinc-200/80 bg-[#F3F2EE]/75 p-3.5">
                <div className="mb-2.5 flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-500">
                  <Sparkles className="h-3 w-3 text-[#111315]" />
                  Demo Scenario Presets (1-Click Load)
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <motion.button
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.985 }}
                    type="button"
                    onClick={() => applyDemoPreset("routine")}
                    className="inline-flex h-full items-center justify-center gap-1.5 rounded-lg border border-emerald-300/90 bg-white px-2.5 py-2 text-center text-[11px] font-semibold leading-tight text-emerald-900 shadow-2xs transition-colors hover:bg-emerald-50"
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
                    <span>1. Routine Automated</span>
                  </motion.button>
                  <motion.button
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.985 }}
                    type="button"
                    onClick={() => applyDemoPreset("sensitive")}
                    className="inline-flex h-full items-center justify-center gap-1.5 rounded-lg border border-rose-300/90 bg-white px-2.5 py-2 text-center text-[11px] font-semibold leading-tight text-rose-900 shadow-2xs transition-colors hover:bg-rose-50"
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-600" />
                    <span>2. Sensitive & Masked</span>
                  </motion.button>
                  <motion.button
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.985 }}
                    type="button"
                    onClick={() => applyDemoPreset("sla_dup")}
                    className="inline-flex h-full items-center justify-center gap-1.5 rounded-lg border border-amber-300/90 bg-white px-2.5 py-2 text-center text-[11px] font-semibold leading-tight text-amber-950 shadow-2xs transition-colors hover:bg-amber-50"
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600" />
                    <span>3. Duplicate / SLA (MR)</span>
                  </motion.button>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-1 flex-col justify-between space-y-3.5">
              <div className="group relative flex-1">
                <textarea
                  rows={6}
                  value={complaintText}
                  onChange={(e) => setComplaintText(e.target.value)}
                  placeholder="Describe your issue in Marathi, Hindi, or English (e.g., 'वजिराबाद, नांदेड येथे ३ दिवसांपासून पाणी पुरवठा बंद आहे')..."
                  className="h-full min-h-[170px] w-full rounded-xl border border-zinc-300 bg-[#FAF9F6]/60 p-3.5 pr-12 text-sm leading-relaxed text-[#111315] placeholder:text-zinc-400 focus:border-[#111315] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#111315]/8"
                />
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  title="Voice Input (Web Speech API)"
                  aria-label="Toggle Voice Input"
                  className={`absolute bottom-3 right-3 rounded-lg border p-2 transition ${
                    listening
                      ? "animate-pulse border-rose-600 bg-rose-600 text-white"
                      : "border-zinc-200 bg-white text-zinc-700 hover:border-[#111315] hover:text-[#111315]"
                  }`}
                >
                  {listening ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200/80 bg-[#FAF9F6] px-3.5 py-2.5">
                  <label
                    htmlFor="demo-age-hours"
                    className="font-mono text-[11px] font-medium text-zinc-600"
                  >
                    Demo Age (Hours Ago for SLA Breach Simulation):
                  </label>
                  <input
                    id="demo-age-hours"
                    type="number"
                    min="0"
                    max="720"
                    value={simulatedHoursAgo}
                    onChange={(e) => setSimulatedHoursAgo(e.target.value)}
                    className="w-24 rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-center font-mono text-xs font-semibold tabular-nums text-[#111315] focus:border-[#111315] focus:outline-none"
                  />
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
                  className="w-full py-2.5 text-xs"
                >
                  {extracting ? (
                    <KineticLoader label="Extracting Draft (Intake Node)" />
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      Extract Draft & Run Confirmation Gate
                    </>
                  )}
                </DisplacementButton>
              </div>
            </div>
          </section>

          {/* Animated Citizen Confirmation Gate */}
          <AnimatePresence>
            {draftResult && (
              <motion.form
                key="confirmation-gate"
                initial={{ opacity: 0, y: 14, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.99 }}
                transition={{ type: "spring", stiffness: 320, damping: 28 }}
                onSubmit={handleConfirmSubmit}
                className="overflow-hidden rounded-2xl border border-[#111315] bg-white shadow-[0_12px_32px_-12px_rgba(17,19,21,0.18)]"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 bg-[#111315] px-6 py-4 text-[#FAF9F6]">
                  <div>
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-400">
                      Stage 2 · Citizen Confirmation Gate
                    </span>
                    <h3 className="mt-1 text-sm font-bold leading-snug">
                      {draftResult.draft.confirmation_prompt}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span className="rounded border border-white/15 bg-white/10 px-2 py-0.5 uppercase">
                      {draftResult.draft.original_language}
                    </span>
                    <span className="rounded border border-white/15 bg-white/10 px-2 py-0.5">
                      {(draftResult.draft.confidence * 100).toFixed(0)}% conf
                    </span>
                  </div>
                </div>

                <div className="space-y-4 p-6">
                  {draftResult.policy_preview?.sensitive && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-950">
                      <Lock className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                      <div>
                        <span className="font-bold">
                          Sensitive & Identity-Hiding Guardrail Active:
                        </span>{" "}
                        Personal identifiers and locality are masked from public and dashboard records, and this case is locked to mandatory human review.
                      </div>
                    </div>
                  )}

                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        AI Extracted Summary (Editable)
                      </label>
                      <textarea
                        rows={2}
                        value={confirmedSummary}
                        onChange={(e) => setConfirmedSummary(e.target.value)}
                        className={inputClass}
                      />
                    </div>

                    <div>
                      <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        Category Master
                      </label>
                      <select
                        value={confirmedCatId}
                        onChange={(e) => setConfirmedCatId(e.target.value)}
                        className={inputClass}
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
                      <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        Urgency
                      </label>
                      <select
                        value={confirmedUrgency}
                        onChange={(e) => setConfirmedUrgency(e.target.value)}
                        className={inputClass}
                      >
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                        <option value="Critical">Critical</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        Broad Taluka (Nanded District)
                      </label>
                      <select
                        value={confirmedTaluka}
                        onChange={(e) => setConfirmedTaluka(e.target.value)}
                        className={inputClass}
                      >
                        {TALUKAS.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        Broad Locality / Ward
                      </label>
                      <input
                        type="text"
                        value={confirmedLocality}
                        onChange={(e) => setConfirmedLocality(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                  </div>

                  {draftResult.draft.missing_details?.length > 0 && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                      <span className="font-bold">Follow-Up Details Requested:</span>{" "}
                      {draftResult.draft.missing_details.join(" | ")}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-zinc-100 pt-4">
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
                          Confirm & Submit Grievance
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
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22 }}
                className="rounded-2xl border border-emerald-300 bg-white p-6 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3.5">
                  <div className="flex items-center gap-2 text-emerald-800">
                    <CheckCircle2 className="h-5 w-5" />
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
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-[#FAF9F6] px-2.5 py-1.5 text-xs font-semibold text-[#111315] hover:border-[#111315]"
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

                <p className="mt-3 rounded-xl border border-zinc-200/80 bg-[#FAF9F6] p-3 text-xs leading-relaxed text-zinc-700">
                  {submittedResult.grievance.ai_summary}
                </p>

                <div className="mt-4 grid gap-2.5 text-xs sm:grid-cols-4">
                  <div className="rounded-xl border border-zinc-200/80 bg-[#FAF9F6] p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                      Status
                    </div>
                    <div className="mt-1">
                      <StatusBadge status={submittedResult.grievance.status} />
                    </div>
                  </div>
                  <div className="rounded-xl border border-zinc-200/80 bg-[#FAF9F6] p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                      Priority Score
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold tabular-nums text-[#111315]">
                      {submittedResult.grievance.priority_score} / 10
                    </div>
                  </div>
                  <div className="rounded-xl border border-zinc-200/80 bg-[#FAF9F6] p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                      Department
                    </div>
                    <div className="mt-1 font-semibold text-[#111315]">
                      {submittedResult.grievance.department_name}
                    </div>
                  </div>
                  <div className="rounded-xl border border-zinc-200/80 bg-[#FAF9F6] p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                      SLA Monitor
                    </div>
                    <div className="mt-1 font-mono font-bold tabular-nums text-[#111315]">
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

        {/* Right: Citizen Grievance Tracker & Dispute Loop */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          <section className="rounded-2xl border border-zinc-200/90 bg-white p-6 shadow-[0_1px_3px_rgba(17,19,21,0.04)]">
            <div className="flex items-center gap-2.5 border-b border-zinc-100 pb-4">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-[#F3F2EE] text-[#111315]">
                <FileSearch className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold tracking-normal text-[#111315]">
                  Track Status & Citizen Dispute Loop
                </h3>
                <p className="text-[11px] text-zinc-500">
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
                className="flex-1 rounded-lg border border-zinc-300 bg-[#FAF9F6] px-3 py-2 font-mono text-xs tabular-nums text-[#111315] focus:border-[#111315] focus:bg-white focus:outline-none"
              />
              <DisplacementButton type="submit" variant="primary">
                Track
              </DisplacementButton>
            </form>

            {trackMsg && (
              <div className="mt-3 rounded-lg border border-zinc-300 bg-[#F3F2EE] px-3 py-2 text-xs font-semibold text-[#111315]">
                {trackMsg}
              </div>
            )}

            {trackedGrievance ? (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-4 space-y-3 rounded-xl border border-zinc-200 bg-[#FAF9F6] p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 pb-2.5">
                  <span className="font-mono text-sm font-bold tabular-nums text-[#111315]">
                    {trackedGrievance.grievance_id}
                  </span>
                  <StatusBadge status={trackedGrievance.status} />
                </div>

                <div className="space-y-1.5 text-zinc-700">
                  <div>
                    <span className="font-semibold text-[#111315]">Category:</span>{" "}
                    {trackedGrievance.category} — {trackedGrievance.subcategory}
                  </div>
                  <div>
                    <span className="font-semibold text-[#111315]">Location:</span>{" "}
                    {trackedGrievance.broad_location_locality},{" "}
                    {trackedGrievance.broad_location_taluka}
                  </div>
                  <div>
                    <span className="font-semibold text-[#111315]">Policy Gate:</span>{" "}
                    {trackedGrievance.policy_gate_reason}
                  </div>
                </div>

                {trackedGrievance.resolution_text && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-950">
                    <span className="font-bold">Resolution:</span>{" "}
                    {trackedGrievance.resolution_text}
                  </div>
                )}

                <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-amber-900">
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
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    Sensitive Case: Protected under Human-Review Guardrail
                  </div>
                )}

                <div className="border-t border-zinc-200/80 pt-3">
                  <label className="mb-1.5 block font-semibold text-[#111315]">
                    Not satisfied? File Citizen Dispute & Escalation
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      placeholder="Explain why you dispute this outcome..."
                      className="flex-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs focus:border-[#111315] focus:outline-none"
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
              <div className="mt-4 rounded-xl border border-dashed border-zinc-300 bg-[#FAF9F6] p-5 text-center text-xs leading-relaxed text-zinc-500">
                Submit a grievance or enter an existing{" "}
                <span className="font-mono font-semibold text-[#111315]">
                  GRV-2026-…
                </span>{" "}
                reference number to inspect live policy-gate status and file a dispute if needed.
              </div>
            )}
          </section>

          {/* 5-Agent Redressal Pipeline Quick Reference Strip */}
          <section className="flex flex-1 flex-col justify-between rounded-2xl border border-zinc-200/90 bg-white p-6 shadow-[0_1px_3px_rgba(17,19,21,0.04)]">
            <div>
              <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#111315]" />
                  <h4 className="text-xs font-bold tracking-normal text-[#111315]">
                    5-Agent Redressal Pipeline
                  </h4>
                </div>
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  LangGraph
                </span>
              </div>

              <div className="mt-3.5 grid grid-cols-5 gap-1.5 font-mono text-[10px] font-semibold text-[#111315]">
                {["1. Intake", "2. RAG", "3. Policy", "4. SLA", "5. Action"].map(
                  (step) => (
                    <span
                      key={step}
                      className="truncate whitespace-nowrap rounded-md border border-zinc-200 bg-[#FAF9F6] px-1.5 py-1.5 text-center"
                      title={step}
                    >
                      {step}
                    </span>
                  )
                )}
              </div>
            </div>

            <dl className="mt-4 space-y-2.5 border-t border-zinc-100 pt-3.5 text-[11px] leading-snug text-zinc-600">
              <div className="flex justify-between gap-3">
                <dt className="font-semibold text-[#111315]">Multilingual Intake</dt>
                <dd className="text-right text-zinc-500">MR / HI / EN text &amp; voice</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="font-semibold text-[#111315]">Vector RAG &amp; Cluster</dt>
                <dd className="text-right text-zinc-500">Top-5 precedents · 7d dedup</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="font-semibold text-[#111315]">Policy Gatekeeper</dt>
                <dd className="text-right text-zinc-500">Zero auto-close on sensitive</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="font-semibold text-[#111315]">SLA &amp; Action Audit</dt>
                <dd className="text-right text-zinc-500">Breach alerts · Langfuse trace</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
