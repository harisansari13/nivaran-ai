import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  ShieldAlert,
  X,
} from "lucide-react";
import {
  DISCLOSURE_VARIANTS,
  EASE_SNAP,
  MODAL_BACKDROP_VARIANTS,
  MODAL_PANEL_VARIANTS,
  SPRING_POP,
} from "../lib/motion";

const AGENT_STAGE_META = [
  { match: "intake", stage: "Intake" },
  { match: "rag", stage: "RAG" },
  { match: "policy", stage: "Policy Gate" },
  { match: "sla", stage: "SLA" },
  { match: "action", stage: "Action" },
];

function getStageLabel(agentName, idx) {
  const lower = String(agentName || "").toLowerCase();
  const found = AGENT_STAGE_META.find((m) => lower.includes(m.match));
  if (found) return found.stage;
  return AGENT_STAGE_META[idx]?.stage || agentName || `Step ${idx + 1}`;
}

function isValidHttpUrl(url) {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  if (/undefined|null|placeholder|example\.com/i.test(trimmed)) return false;
  return true;
}

function CollapsiblePayload({ title, data }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-white/10 bg-[#111226]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] font-semibold text-slate-100 transition-colors duration-150 hover:bg-violet-500/10"
      >
        <span>{title}</span>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            variants={DISCLOSURE_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            className="border-t border-white/[0.08]"
          >
            <pre className="overflow-x-auto bg-[#0E0F21] p-3 font-mono text-[11px] leading-relaxed text-slate-100">
              {JSON.stringify(data, null, 2)}
            </pre>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function TraceModal({ trace, onClose }) {
  const [copiedKey, setCopiedKey] = useState("");
  const copyTimerRef = useRef(null);
  const closeBtnRef = useRef(null);
  const traceUrl = trace?.langfuse_trace_url || trace?.langfuse_url;
  const hasRealLangfuseUrl = isValidHttpUrl(traceUrl);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!trace) return undefined;
    const prevActive = document.activeElement;
    closeBtnRef.current?.focus();
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (prevActive && typeof prevActive.focus === "function") {
        prevActive.focus();
      }
    };
  }, [trace, onClose]);

  const handleCopy = async (key, value) => {
    if (!value) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(String(value));
      }
    } catch {
      // Ignore clipboard permission errors
    }
    setCopiedKey(key);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedKey(""), 1600);
  };

  return (
    <AnimatePresence>
      {trace && (
        <motion.div
          key="trace-backdrop"
          variants={MODAL_BACKDROP_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#14162E]/45 p-4 backdrop-blur-sm"
        >
          <motion.div
            key="trace-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="trace-modal-title"
            variants={MODAL_PANEL_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-white/10 bg-[#0E0F21] shadow-2xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#14162E] px-6 py-4 text-white">
              <div className="min-w-0">
                <div
                  id="trace-modal-title"
                  className="flex items-center gap-2 text-xs font-semibold text-violet-200"
                >
                  <Activity className="h-3.5 w-3.5" />
                  5-Agent LangGraph Execution Trace
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy("gid", trace.grievance_id)}
                    title="Copy Grievance ID"
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/20 bg-white/[0.08] px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-white transition-colors duration-150 hover:bg-white/[0.15]"
                  >
                    <span>{trace.grievance_id}</span>
                    {copiedKey === "gid" ? (
                      <Check className="h-3 w-3 text-violet-200" />
                    ) : (
                      <Copy className="h-3 w-3 text-white/80" />
                    )}
                  </button>
                  {trace.trace_id && (
                    <button
                      type="button"
                      onClick={() => handleCopy("tid", trace.trace_id)}
                      title="Copy Trace ID"
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/20 bg-white/[0.08] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-violet-200 transition-colors duration-150 hover:bg-white/[0.15]"
                    >
                      <span>trace: {trace.trace_id}</span>
                      {copiedKey === "tid" ? (
                        <Check className="h-3 w-3 text-violet-200" />
                      ) : (
                        <Copy className="h-3 w-3 text-violet-200/80" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                {hasRealLangfuseUrl && (
                  <a
                    href={traceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/[0.10] px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-white/[0.18]"
                  >
                    Open in Langfuse <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <button
                  ref={closeBtnRef}
                  type="button"
                  onClick={onClose}
                  aria-label="Close trace modal"
                  className="rounded-lg border border-white/25 bg-white/[0.10] p-1.5 text-white transition-colors duration-150 hover:bg-white/[0.18] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DCEBF3]"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>
            </div>

            <div className="max-h-[72vh] overflow-y-auto bg-[#0B0C1C] p-6">
              {(trace.spans || []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/12 bg-[#0E0F21] p-8 text-center text-xs text-slate-300">
                  No agent spans recorded yet for{" "}
                  <span className="font-mono font-bold text-slate-100">
                    {trace.grievance_id}
                  </span>
                  . If this ticket was just queued, refresh shortly.
                </div>
              ) : (
              <div className="relative space-y-4 pl-8">
                <motion.div
                  aria-hidden="true"
                  initial={{ scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.28, ease: EASE_SNAP }}
                  className="absolute bottom-5 left-3 top-5 w-0.5 origin-top bg-[#14162E]/20"
                />

                {(trace.spans || []).map((span, idx) => {
                  const stageLabel = getStageLabel(span.agent, idx);
                  const precedents =
                    span.output_summary?.retrieved_case_ids ||
                    span.output_summary?.matched_case_ids ||
                    [];
                  const isAlert =
                    span.status === "HUMAN_REVIEW" ||
                    span.status === "SLA_BREACH_RISK" ||
                    span.status === "DUPLICATE_CLUSTER_LINKED" ||
                    span.status === "BLOCKED";

                  return (
                    <motion.div
                      key={span.span_id || idx}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        delay: idx * 0.045,
                        duration: 0.22,
                        ease: EASE_SNAP,
                      }}
                      className="relative rounded-xl border border-white/10 bg-[#0E0F21] p-4 shadow-2xs"
                    >
                      <motion.span
                        initial={{ scale: 0.75, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ delay: idx * 0.045, ...SPRING_POP }}
                        className={`absolute -left-8 top-4 flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[11px] font-bold tabular-nums ${
                          isAlert
                            ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
                            : "border-purple-400/50 bg-[#14162E] text-white"
                        }`}
                      >
                        {idx + 1}
                      </motion.span>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-[#14162E] px-2 py-0.5 text-[11px] font-bold text-white">
                            {stageLabel}
                          </span>
                          <span className="font-mono text-xs font-semibold text-slate-100">
                            {span.agent}
                          </span>
                          <span className="rounded border border-white/12 bg-violet-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-100">
                            {span.tool_action}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                              isAlert
                                ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
                                : "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                            }`}
                          >
                            {isAlert ? (
                              <ShieldAlert className="h-3 w-3" />
                            ) : (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                            {span.status}
                          </span>

                          {span.confidence !== null && span.confidence !== undefined && (
                            <span className="rounded border border-white/10 bg-[#111226] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-slate-100">
                              conf {Number(span.confidence).toFixed(2)}
                            </span>
                          )}

                          <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-slate-400">
                            <Clock className="h-3 w-3" /> {span.duration_ms}ms
                          </span>
                        </div>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                        <span>
                          Policy:{" "}
                          <span className="font-mono font-semibold text-slate-100">
                            {span.policy_rule}
                          </span>
                        </span>
                        {Array.isArray(precedents) && precedents.length > 0 && (
                          <span className="inline-flex flex-wrap items-center gap-1">
                            · Precedents:
                            {precedents.map((pid) => (
                              <span
                                key={pid}
                                className="rounded border border-white/12 bg-violet-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-100"
                              >
                                {pid}
                              </span>
                            ))}
                          </span>
                        )}
                      </div>

                      <div className="mt-3 grid gap-2.5 md:grid-cols-2">
                        <CollapsiblePayload
                          title="Sanitized Inputs"
                          data={span.input_summary}
                        />
                        <CollapsiblePayload
                          title="Structured Outputs"
                          data={span.output_summary}
                        />
                      </div>
                    </motion.div>
                  );
                })}
              </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
