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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0E0F21] px-5 py-4 shadow-[0_8px_24px_-14px_rgba(0,0,0,0.65)]">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-600 font-mono text-xs font-bold text-white">
            {policy?.version || "V1"}
          </span>
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              Live Policy &amp; Schema Manager
            </h3>
            <p className="text-xs text-slate-400">
              Apply versioned policy updates live with zero restart, strict validation, and idempotent migration.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => load(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111226] px-3 text-xs font-semibold text-white hover:bg-[#1B1E3B]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {feedback.text && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === "err"
              ? "border-rose-500/30 bg-rose-500/15 text-rose-300"
              : "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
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
        <section className="rounded-xl border border-white/[0.08] bg-[#0E0F21] p-5">
          <div className="flex items-center gap-2 border-b border-white/[0.08] pb-3">
            <ShieldCheck className="h-4 w-4 text-emerald-300" />
            <h4 className="font-display text-sm font-semibold text-white">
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
                className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
              >
                {busy === ver ? `Applying ${ver}...` : `Apply ${ver}`}
              </button>
            ))}
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={handleReapply}
              className="rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-600 hover:text-white disabled:opacity-50"
            >
              {busy === "reapply" ? "Checking..." : "Re-apply Active (Idempotency)"}
            </button>
          </div>
          <p className="mt-3 text-[11px] text-slate-400">
            Active Version: <strong className="font-mono text-white">{policy?.version || "V1"}</strong> · Departments:{" "}
            <strong className="font-mono text-white">
              {Array.isArray(policy?.departments)
                ? policy.departments.length
                : Object.keys(policy?.departments || {}).length}
            </strong>{" "}
            · Categories:{" "}
            <strong className="font-mono text-white">
              {Array.isArray(policy?.categories)
                ? policy.categories.length
                : Object.keys(policy?.categories || {}).length}
            </strong>
          </p>
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-[#0E0F21] p-5">
          <div className="flex items-center gap-2 border-b border-white/[0.08] pb-3">
            <FileWarning className="h-4 w-4 text-amber-300" />
            <h4 className="font-display text-sm font-semibold text-white">
              Invalid Policy Rejection Checks (invalid_V3)
            </h4>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {INVALID_CASES.map((ic) => (
              <div
                key={ic.file}
                className="rounded-lg border border-white/[0.08] bg-[#111226] p-2.5 text-xs"
              >
                <div className="font-mono font-semibold text-white">{ic.file}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{ic.desc}</div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
