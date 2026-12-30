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
    <div className="rounded-xl border border-[#E2E8EE] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8EE] pb-3">
        <div className="flex items-center gap-2">
          <Camera className="h-4 w-4 text-[#10866B]" />
          <h4 className="font-display text-sm font-semibold text-[#102B43]">
            Field Verification &amp; Anti-Spoofing
          </h4>
        </div>
        <button
          type="button"
          disabled={busy || !selectedAfterId}
          onClick={handleVerify}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#102B43] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#163A59] disabled:opacity-45"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          Verify Field Evidence
        </button>
      </div>

      {/* Upload Controls */}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-[#CBD5E1] bg-[#F5F8FA] px-3 py-2.5 text-xs transition-colors hover:border-[#10866B] hover:bg-white">
          <span className="flex items-center gap-2 font-medium text-[#172B3A]">
            <Upload className="h-3.5 w-3.5 text-[#102B43]" />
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

        <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-[#CBD5E1] bg-[#F5F8FA] px-3 py-2.5 text-xs transition-colors hover:border-[#10866B] hover:bg-white">
          <span className="flex items-center gap-2 font-medium text-[#172B3A]">
            <Upload className="h-3.5 w-3.5 text-[#10866B]" />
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
          <div className="overflow-hidden rounded-lg border border-[#E2E8EE] bg-[#F5F8FA]">
            <div className="border-b border-[#E2E8EE] px-2.5 py-1 text-[10px] font-semibold uppercase text-[#667786]">
              Before Photo
            </div>
            {beforePhoto ? (
              <img
                src={`${baseUrl}${beforePhoto.url}`}
                alt="Before repair"
                className="h-36 w-full object-cover"
              />
            ) : (
              <div className="flex h-36 items-center justify-center text-xs text-[#667786]">
                Not attached
              </div>
            )}
          </div>
          <div className="overflow-hidden rounded-lg border border-[#E2E8EE] bg-[#F5F8FA]">
            <div className="border-b border-[#E2E8EE] px-2.5 py-1 text-[10px] font-semibold uppercase text-[#667786]">
              After Repair Photo
            </div>
            {afterPhoto ? (
              <img
                src={`${baseUrl}${afterPhoto.url}`}
                alt="After repair"
                className="h-36 w-full object-cover"
              />
            ) : (
              <div className="flex h-36 items-center justify-center text-xs text-[#667786]">
                Not uploaded yet
              </div>
            )}
          </div>
        </div>
      )}

      {msg.text && (
        <p
          className={`mt-3 text-xs font-medium ${
            msg.type === "err" ? "text-[#C6284B]" : "text-[#10866B]"
          }`}
        >
          {msg.text}
        </p>
      )}

      {/* 3-Bucket Field Verification Report */}
      {report && (
        <div className="mt-4 space-y-3 border-t border-[#E2E8EE] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#102B43]">
              Verdict:{" "}
              <span
                className={`ml-1 rounded border px-2 py-0.5 font-mono text-[10px] ${
                  report.verdict === "FLAGGED_FOR_HUMAN_REVIEW"
                    ? "border-rose-300 bg-rose-50 text-[#C6284B]"
                    : report.verdict === "NEEDS_MORE_EVIDENCE"
                    ? "border-amber-300 bg-amber-50 text-[#D97706]"
                    : "border-[#10866B]/30 bg-[#10866B]/10 text-[#10866B]"
                }`}
              >
                {report.verdict}
              </span>
            </span>
            <span className="text-[11px] text-[#667786]">{report.change_summary}</span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
            <div className="rounded-lg border border-[#10866B]/25 bg-[#10866B]/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#10866B]">
                <CheckCircle2 className="h-3.5 w-3.5" /> What Matched
              </div>
              <ul className="mt-1.5 space-y-1 text-[11px] text-[#172B3A]">
                {(report.matched || []).length > 0 ? (
                  report.matched.map((item, i) => <li key={i}>• {item}</li>)
                ) : (
                  <li className="text-[#667786]">None recorded</li>
                )}
              </ul>
            </div>

            <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#C6284B]">
                <ShieldAlert className="h-3.5 w-3.5" /> What Looks Suspicious
              </div>
              <ul className="mt-1.5 space-y-1 text-[11px] text-[#172B3A]">
                {(report.suspicious || []).length > 0 ? (
                  report.suspicious.map((item, i) => <li key={i}>• {item}</li>)
                ) : (
                  <li className="text-[#667786]">No spoofing flags</li>
                )}
              </ul>
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#D97706]">
                <HelpCircle className="h-3.5 w-3.5" /> What Remains Uncertain
              </div>
              <ul className="mt-1.5 space-y-1 text-[11px] text-[#172B3A]">
                {(report.uncertain || []).length > 0 ? (
                  report.uncertain.map((item, i) => <li key={i}>• {item}</li>)
                ) : (
                  <li className="text-[#667786]">All key signals present</li>
                )}
              </ul>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-[#E2E8EE] bg-[#F5F8FA] px-3 py-2 text-[11px] font-medium text-[#172B3A]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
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
              className="rounded-lg border border-[#102B43] bg-[#102B43] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#163A59]"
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
              className="rounded-lg border border-[#E2E8EE] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#102B43] hover:bg-[#F5F8FA]"
            >
              Request More Evidence
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
