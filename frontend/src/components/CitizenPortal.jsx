import React, { useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  Lock,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { api } from "../api";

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
      setError("Web Speech API is not supported in this browser. Please type your complaint.");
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

  const handleExtract = async (customText = null, customLang = null, simHours = null) => {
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
        `Dispute logged (DISPUTED_REOPENED). Escalation work-order ${data.escalation_work_order.work_order_id} created.`
      );
      onSubmitted?.();
    } catch (err) {
      setTrackMsg(err.message);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-7">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                <Bot className="h-5 w-5 text-indigo-600" />
                Multilingual Citizen Grievance Intake (MR / HI / EN)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Step 1: Conversational Draft Extraction. Step 2: Citizen Confirmation Gate before LangGraph execution.
              </p>
            </div>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="auto">Auto Detect (MR / HI / EN)</option>
              <option value="mr">मराठी (Marathi)</option>
              <option value="hi">हिन्दी (Hindi)</option>
              <option value="en">English</option>
            </select>
          </div>

          <div className="mt-4 rounded-xl bg-slate-50 p-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
              HackFusion 4.0 Demo Scenarios (1-Click Load)
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => applyDemoPreset("routine")}
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                1. Routine Automated Case
              </button>
              <button
                type="button"
                onClick={() => applyDemoPreset("sensitive")}
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
              >
                2. Sensitive & Identity-Hiding
              </button>
              <button
                type="button"
                onClick={() => applyDemoPreset("sla_dup")}
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                3. Duplicate / SLA-Breach Alert (MR)
              </button>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            <div className="relative">
              <textarea
                rows={4}
                value={complaintText}
                onChange={(e) => setComplaintText(e.target.value)}
                placeholder="Type or speak your complaint in Marathi, Hindi, or English..."
                className="w-full rounded-xl border border-slate-300 bg-white p-3.5 pr-12 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              <button
                type="button"
                onClick={toggleVoiceInput}
                title="Voice Input (Web Speech API)"
                className={`absolute bottom-3 right-3 rounded-lg p-2 transition ${
                  listening
                    ? "animate-pulse bg-rose-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-indigo-100 hover:text-indigo-700"
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
            </div>

            <div className="flex items-center gap-3">
              <label className="text-[11px] font-semibold text-slate-600">
                Demo Age (Hours Ago for SLA Breach Simulation):
              </label>
              <input
                type="number"
                min="0"
                max="720"
                value={simulatedHoursAgo}
                onChange={(e) => setSimulatedHoursAgo(e.target.value)}
                className="w-28 rounded-lg border border-slate-300 px-3 py-1 text-xs"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={() => handleExtract()}
              disabled={extracting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              {extracting
                ? "Analyzing Complaint (Intake Node)..."
                : "Extract Draft & Run Confirmation Gate"}
            </button>
          </div>
        </div>

        {draftResult && (
          <form
            onSubmit={handleConfirmSubmit}
            className="rounded-2xl border-2 border-indigo-200 bg-white p-6 shadow-md"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold uppercase text-indigo-800">
                  Citizen Confirmation Gate
                </span>
                <h3 className="mt-1 text-base font-bold text-slate-900">
                  {draftResult.draft.confirmation_prompt}
                </h3>
              </div>
              <div className="text-right font-mono text-xs text-slate-500">
                <div>Lang: {draftResult.draft.original_language}</div>
                <div>Conf: {(draftResult.draft.confidence * 100).toFixed(0)}%</div>
              </div>
            </div>

            {draftResult.policy_preview?.sensitive && (
              <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div>
                  <span className="font-bold">Sensitive & Identity-Hiding Protection Active:</span>{" "}
                  Personal identifiers and locality are redacted, and the case is locked to mandatory human review.
                </div>
              </div>
            )}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">
                  AI Summary (Editable Before Submission)
                </label>
                <textarea
                  rows={2}
                  value={confirmedSummary}
                  onChange={(e) => setConfirmedSummary(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Category (Category Master)
                </label>
                <select
                  value={confirmedCatId}
                  onChange={(e) => setConfirmedCatId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs"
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
                <label className="block text-xs font-semibold text-slate-700">
                  Urgency
                </label>
                <select
                  value={confirmedUrgency}
                  onChange={(e) => setConfirmedUrgency(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs"
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                  <option value="Critical">Critical</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Broad Taluka (Nanded District)
                </label>
                <select
                  value={confirmedTaluka}
                  onChange={(e) => setConfirmedTaluka(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs"
                >
                  {TALUKAS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Broad Locality / Ward
                </label>
                <input
                  type="text"
                  value={confirmedLocality}
                  onChange={(e) => setConfirmedLocality(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs"
                />
              </div>
            </div>

            {draftResult.draft.missing_details?.length > 0 && (
              <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <span className="font-semibold">Follow-Up Questions:</span>{" "}
                {draftResult.draft.missing_details.join(" | ")}
              </div>
            )}

            <div className="mt-4 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDraftResult(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Edit Input
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                {submitting
                  ? "Running 5-Agent LangGraph Pipeline..."
                  : "Confirm & Submit Grievance"}
              </button>
            </div>
          </form>
        )}

        {submittedResult && (
          <div className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" />
                <span className="text-sm font-bold">
                  Ticket Created: {submittedResult.grievance.grievance_id}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {submittedResult.langfuse_trace_url && (
                  <a
                    href={submittedResult.langfuse_trace_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                  >
                    Langfuse URL <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => onOpenTrace(submittedResult.grievance.grievance_id)}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Inspect 5-Agent Trace
                </button>
              </div>
            </div>

            <p className="mt-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              {submittedResult.grievance.ai_summary}
            </p>

            <div className="mt-3 grid gap-2 text-xs sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 p-2.5">
                <div className="text-slate-400">Status</div>
                <div className="font-bold text-slate-900">
                  {submittedResult.grievance.status}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-2.5">
                <div className="text-slate-400">Priority Score</div>
                <div className="font-bold text-slate-900">
                  {submittedResult.grievance.priority_score} / 10
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-2.5">
                <div className="text-slate-400">Department</div>
                <div className="font-semibold text-slate-900">
                  {submittedResult.grievance.department_name}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-2.5">
                <div className="text-slate-400">SLA Breach Risk</div>
                <div className="font-bold text-slate-900">
                  {submittedResult.grievance.sla_breach_risk ? "HIGH RISK" : "ON TRACK"} (
                  {submittedResult.grievance.sla_days}d demo)
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Citizen Tracker & Dispute Portal */}
      <div className="space-y-6 lg:col-span-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <FileSearch className="h-5 w-5 text-indigo-600" />
            Track Status & Citizen Dispute Loop
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Every complaint preserves its own Grievance ID. Dissatisfied citizens can trigger DISPUTED_REOPENED escalation.
          </p>

          <form onSubmit={handleTrackLookup} className="mt-4 flex gap-2">
            <input
              type="text"
              value={trackId}
              onChange={(e) => setTrackId(e.target.value)}
              placeholder="GRV-2026-XXXXXX"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Track
            </button>
          </form>

          {trackMsg && (
            <div className="mt-3 rounded-lg bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-800">
              {trackMsg}
            </div>
          )}

          {trackedGrievance && (
            <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-slate-900">
                  {trackedGrievance.grievance_id}
                </span>
                <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 font-bold text-indigo-800">
                  {trackedGrievance.status}
                </span>
              </div>

              <div className="text-slate-700">
                <span className="font-semibold">Category:</span> {trackedGrievance.category} —{" "}
                {trackedGrievance.subcategory}
              </div>
              <div className="text-slate-700">
                <span className="font-semibold">Location:</span>{" "}
                {trackedGrievance.broad_location_locality},{" "}
                {trackedGrievance.broad_location_taluka}
              </div>
              <div className="text-slate-700">
                <span className="font-semibold">Policy Gate Reason:</span>{" "}
                {trackedGrievance.policy_gate_reason}
              </div>
              {trackedGrievance.resolution_text && (
                <div className="rounded-lg bg-emerald-50 p-2 text-emerald-900">
                  <span className="font-semibold">Resolution:</span>{" "}
                  {trackedGrievance.resolution_text}
                </div>
              )}
              <div className="flex items-center gap-1.5 text-amber-800">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  SLA Risk:{" "}
                  <b>{trackedGrievance.sla_breach_risk ? "BREACH RISK" : "ON TRACK"}</b> (Demo
                  SLA: {trackedGrievance.sla_days}d)
                </span>
              </div>

              {trackedGrievance.sensitive && (
                <div className="flex items-center gap-1.5 rounded-lg bg-rose-100 px-2.5 py-1.5 font-semibold text-rose-900">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  Sensitive Case: Protected under Human-Review Guardrail
                </div>
              )}

              <div className="border-t border-slate-200 pt-3">
                <label className="block font-semibold text-slate-700">
                  Not satisfied? File Citizen Dispute & Escalation
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    type="text"
                    value={disputeReason}
                    onChange={(e) => setDisputeReason(e.target.value)}
                    placeholder="Explain why you dispute this outcome..."
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleRaiseDispute}
                    className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700"
                  >
                    Dispute
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
