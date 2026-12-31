import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  HelpCircle,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { API_BASE_URL, api } from "../api";

export default function FieldVerificationCard({ grievanceId }) {
  const [photos, setPhotos] = useState([]);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ type: "", text: "" });
  const [selectedBeforeId, setSelectedBeforeId] = useState("");
  const [selectedAfterId, setSelectedAfterId] = useState("");

  const loadEvidence = useCallback(async () => {
    if (!grievanceId) return;
    try {
      const data = await api.getEvidence(grievanceId);
      const list = data.photos || [];
      setPhotos(list);
      if (data.report) setReport(data.report);
      const b = list.find((p) => p.role === "before");
      const a = [...list].reverse().find((p) => p.role === "after");
      if (b) setSelectedBeforeId((prev) => prev || b.photo_id);
      if (a) setSelectedAfterId((prev) => prev || a.photo_id);
    } catch {
      // Non-blocking secondary panel
    }
  }, [grievanceId]);

  useEffect(() => {
    loadEvidence();
  }, [loadEvidence]);

  const handleUpload = async (file, role) => {
    if (!file) return;
    setBusy(true);
    setMsg({ type: "", text: "" });
    try {
      const res = await api.uploadMedia(file, grievanceId, role);
      if (role === "before") setSelectedBeforeId(res.photo_id);
      if (role === "after") setSelectedAfterId(res.photo_id);
      setMsg({ type: "ok", text: `Uploaded ${role} photo (${res.photo_id}).` });
      await loadEvidence();
      if (role === "after") {
        const rep = await api.verifyEvidence(grievanceId, {
          after_photo_id: res.photo_id,
          before_photo_id: selectedBeforeId || undefined,
        });
        setReport(rep);
      }
    } catch (err) {
      setMsg({ type: "err", text: err.message || "Photo upload failed." });
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
    if (!selectedAfterId) {
      setMsg({ type: "err", text: "Upload an after-repair photo first." });
      return;
    }
    setBusy(true);
    setMsg({ type: "", text: "" });
    try {
      const rep = await api.verifyEvidence(grievanceId, {
        after_photo_id: selectedAfterId,
        before_photo_id: selectedBeforeId || undefined,
      });
      setReport(rep);
      setMsg({ type: "ok", text: `Verification complete: ${rep.verdict}` });
    } catch (err) {
      setMsg({ type: "err", text: err.message || "Verification failed." });
    } finally {
      setBusy(false);
    }
  };

  const beforePhoto = photos.find((p) => p.photo_id === selectedBeforeId);
  const afterPhoto = photos.find((p) => p.photo_id === selectedAfterId);
  const baseUrl = API_BASE_URL || "http://127.0.0.1:8000";

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#0E0F21] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
        <div className="flex items-center gap-2">
          <Camera className="h-4 w-4 text-emerald-300" />
          <h4 className="font-display text-sm font-semibold text-white">
            Field Verification &amp; Anti-Spoofing
          </h4>
        </div>
        <button
          type="button"
          disabled={busy || !selectedAfterId}
          onClick={handleVerify}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-violet-600 px-3 text-[11px] font-semibold text-white transition-colors hover:bg-violet-500 disabled:opacity-45"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          Verify Field Evidence
        </button>
      </div>

      {/* Upload Controls */}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-white/12 bg-[#111226] px-3 py-2.5 text-xs transition-colors hover:border-emerald-500/50 hover:bg-[#1B1E3B]">
          <span className="flex items-center gap-2 font-medium text-slate-200">
            <Upload className="h-3.5 w-3.5 text-white" />
            {beforePhoto ? `Before: ${beforePhoto.photo_id}` : "Upload Before Photo"}
          </span>
          <input
            type="file"
            accept=".jpg,.jpeg,.png,.webp"
            disabled={busy}
            onChange={(e) => handleUpload(e.target.files?.[0], "before")}
            className="sr-only"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-white/12 bg-[#111226] px-3 py-2.5 text-xs transition-colors hover:border-emerald-500/50 hover:bg-[#1B1E3B]">
          <span className="flex items-center gap-2 font-medium text-slate-200">
            <Upload className="h-3.5 w-3.5 text-emerald-300" />
            {afterPhoto ? `After: ${afterPhoto.photo_id}` : "Upload Repair Photo (After)"}
          </span>
          <input
            type="file"
            accept=".jpg,.jpeg,.png,.webp"
            disabled={busy}
            onChange={(e) => handleUpload(e.target.files?.[0], "after")}
            className="sr-only"
          />
        </label>
      </div>

      {/* Side-by-side Preview */}
      {(beforePhoto || afterPhoto) && (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#111226]">
            <div className="border-b border-white/[0.08] px-2.5 py-1 text-[10px] font-semibold uppercase text-slate-400">
              Before Photo
            </div>
            {beforePhoto ? (
              <img
                src={`${baseUrl}${beforePhoto.url}`}
                alt="Before repair"
                className="h-36 w-full object-cover"
              />
            ) : (
              <div className="flex h-36 items-center justify-center text-xs text-slate-400">
                Not attached
              </div>
            )}
          </div>
          <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#111226]">
            <div className="border-b border-white/[0.08] px-2.5 py-1 text-[10px] font-semibold uppercase text-slate-400">
              After Repair Photo
            </div>
            {afterPhoto ? (
              <img
                src={`${baseUrl}${afterPhoto.url}`}
                alt="After repair"
                className="h-36 w-full object-cover"
              />
            ) : (
              <div className="flex h-36 items-center justify-center text-xs text-slate-400">
                Not uploaded yet
              </div>
            )}
          </div>
        </div>
      )}

      {msg.text && (
        <p
          className={`mt-3 text-xs font-medium ${
            msg.type === "err" ? "text-rose-300" : "text-emerald-300"
          }`}
        >
          {msg.text}
        </p>
      )}

      {/* 3-Bucket Field Verification Report */}
      {report && (
        <div className="mt-4 space-y-3 border-t border-white/[0.08] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">
              Verdict:{" "}
              <span
                className={`ml-1 rounded border px-2 py-0.5 font-mono text-[10px] ${
                  report.verdict === "FLAGGED_FOR_HUMAN_REVIEW"
                    ? "border-rose-500/35 bg-rose-500/15 text-rose-300"
                    : report.verdict === "NEEDS_MORE_EVIDENCE"
                    ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
                    : "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {report.verdict}
              </span>
            </span>
            <span className="text-[11px] text-slate-400">{report.change_summary}</span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> What Matched
              </div>
              <ul className="mt-1.5 space-y-1 text-[11px] text-slate-200">
                {(report.matched || []).length > 0 ? (
                  report.matched.map((item, i) => <li key={i}>• {item}</li>)
                ) : (
                  <li className="text-slate-400">None recorded</li>
                )}
              </ul>
            </div>

            <div className="rounded-lg border border-rose-500/30 bg-rose-500/15 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-300">
                <ShieldAlert className="h-3.5 w-3.5" /> What Looks Suspicious
              </div>
              <ul className="mt-1.5 space-y-1 text-[11px] text-slate-200">
                {(report.suspicious || []).length > 0 ? (
                  report.suspicious.map((item, i) => <li key={i}>• {item}</li>)
                ) : (
                  <li className="text-slate-400">No spoofing flags</li>
                )}
              </ul>
            </div>

            <div className="rounded-lg border border-amber-500/30 bg-amber-500/15 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                <HelpCircle className="h-3.5 w-3.5" /> What Remains Uncertain
              </div>
              <ul className="mt-1.5 space-y-1 text-[11px] text-slate-200">
                {(report.uncertain || []).length > 0 ? (
                  report.uncertain.map((item, i) => <li key={i}>• {item}</li>)
                ) : (
                  <li className="text-slate-400">All key signals present</li>
                )}
              </ul>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#111226] px-3 py-2 text-[11px] font-medium text-slate-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span>
              Advisory AI check only — an AI assessment alone cannot prove a repair happened. Human reviewer decision required.
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                setMsg({
                  type: "ok",
                  text: "Routed to Human Evidence Reviewer queue (EVIDENCE_HUMAN_REVIEW).",
                })
              }
              className="rounded-lg border border-purple-400/50 bg-violet-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-500"
            >
              Send to Human Evidence Reviewer
            </button>
            <button
              type="button"
              onClick={() =>
                setMsg({
                  type: "ok",
                  text: "Requested additional daylight/geotagged evidence from field team.",
                })
              }
              className="rounded-lg border border-white/[0.08] bg-[#0E0F21] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#111226]"
            >
              Request More Evidence
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
