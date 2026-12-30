import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, FileWarning, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "../api";

const INVALID_CASES = [
  { file: "duplicate_id.csv", label: "Test duplicate_id.csv", desc: "Rejects duplicate category IDs" },
  { file: "unknown_department.csv", label: "Test unknown_department.csv", desc: "Rejects unknown dept reference" },
  { file: "unknown_field.csv", label: "Test unknown_field.csv", desc: "Rejects unknown schema field" },
  { file: "unsafe_closure.csv", label: "Test unsafe_closure.csv", desc: "Blocks unsafe auto-closure rule" },
];

export default function PolicyManagerView() {
  const [policy, setPolicy] = useState(null);
  const [busy, setBusy] = useState("");
  const [feedback, setFeedback] = useState({ type: "", text: "", details: [] });

  const load = useCallback(async (clearFeedback = false) => {
    try {
      const data = await api.getActivePolicy();
      setPolicy(data);
      if (clearFeedback) setFeedback({ type: "", text: "", details: [] });
    } catch (err) {
      setFeedback({ type: "err", text: err.message || "Unable to load active policy.", details: [] });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleApply = async (preset) => {
    setBusy(preset);
    setFeedback({ type: "", text: "", details: [] });
    try {
      const res = await api.applyPolicyPreset(preset);
      setFeedback({
        type: "ok",
        text: res.detail || `Policy ${preset} applied cleanly (zero restart).`,
        details: [],
      });
      await load();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err.message || `Policy ${preset} rejected. Previous rules remain untouched.`,
        details: [],
      });
    } finally {
      setBusy("");
    }
  };

  const handleReapply = async () => {
    setBusy("reapply");
    setFeedback({ type: "", text: "", details: [] });
    try {
      const res = await api.reapplyPolicy();
      setFeedback({
        type: "ok",
        text: res.detail || "Idempotent re-apply complete: zero duplicate work orders created.",
        details: [],
      });
      await load();
    } catch (err) {
      setFeedback({ type: "err", text: err.message || "Re-apply failed.", details: [] });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8EE] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(16,43,67,0.04)]">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#102B43] font-mono text-xs font-bold text-white">
            {policy?.version || "V1"}
          </span>
          <div>
            <h3 className="font-display text-base font-semibold text-[#102B43]">
              Live Policy &amp; Schema Manager
            </h3>
            <p className="text-xs text-[#667786]">
              Apply versioned policy updates live with zero restart, strict validation, and idempotent migration.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => load(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E2E8EE] bg-[#F5F8FA] px-3 text-xs font-semibold text-[#102B43] hover:bg-white"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {feedback.text && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === "err"
              ? "border-rose-200 bg-rose-50 text-[#C6284B]"
              : "border-[#10866B]/30 bg-[#10866B]/10 text-[#10866B]"
          }`}
        >
          {feedback.type === "err" ? (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-[#E2E8EE] bg-white p-5">
          <div className="flex items-center gap-2 border-b border-[#E2E8EE] pb-3">
            <ShieldCheck className="h-4 w-4 text-[#10866B]" />
            <h4 className="font-display text-sm font-semibold text-[#102B43]">
              Activate Valid Policy Bundles (Ordered)
            </h4>
          </div>
          <div className="mt-4 flex flex-wrap gap-2.5">
            {["V2", "V3", "V4"].map((ver) => (
              <button
                key={ver}
                type="button"
                disabled={Boolean(busy)}
                onClick={() => handleApply(ver)}
                className="rounded-lg bg-[#102B43] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#163A59] disabled:opacity-50"
              >
                {busy === ver ? `Applying ${ver}...` : `Apply ${ver}`}
              </button>
            ))}
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={handleReapply}
              className="rounded-lg border border-[#10866B]/40 bg-[#10866B]/10 px-4 py-2 text-xs font-semibold text-[#10866B] transition-colors hover:bg-[#10866B] hover:text-white disabled:opacity-50"
            >
              {busy === "reapply" ? "Checking..." : "Re-apply Active (Idempotency)"}
            </button>
          </div>
          <p className="mt-3 text-[11px] text-[#667786]">
            Active Version: <strong className="font-mono text-[#102B43]">{policy?.version || "V1"}</strong> · Departments:{" "}
            <strong className="font-mono text-[#102B43]">
              {Array.isArray(policy?.departments)
                ? policy.departments.length
                : Object.keys(policy?.departments || {}).length}
            </strong>{" "}
            · Categories:{" "}
            <strong className="font-mono text-[#102B43]">
              {Array.isArray(policy?.categories)
                ? policy.categories.length
                : Object.keys(policy?.categories || {}).length}
            </strong>
          </p>
        </section>

        <section className="rounded-xl border border-[#E2E8EE] bg-white p-5">
          <div className="flex items-center gap-2 border-b border-[#E2E8EE] pb-3">
            <FileWarning className="h-4 w-4 text-[#D97706]" />
            <h4 className="font-display text-sm font-semibold text-[#102B43]">
              Invalid Policy Rejection Checks (invalid_V3)
            </h4>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {INVALID_CASES.map((ic) => (
              <div
                key={ic.file}
                className="rounded-lg border border-[#E2E8EE] bg-[#F5F8FA] p-2.5 text-xs"
              >
                <div className="font-mono font-semibold text-[#102B43]">{ic.file}</div>
                <div className="mt-0.5 text-[11px] text-[#667786]">{ic.desc}</div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
