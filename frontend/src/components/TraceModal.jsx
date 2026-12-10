import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  ShieldAlert,
  X,
} from "lucide-react";

function CollapsiblePayload({ title, data }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-white/[0.08] bg-[#0B0E14]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-zinc-100"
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
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden border-t border-white/[0.06]"
          >
            <pre className="overflow-x-auto bg-[#090B10] p-3 font-mono text-[11px] leading-relaxed text-sky-200/90">
              {JSON.stringify(data, null, 2)}
            </pre>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function TraceModal({ trace, onClose }) {
  const traceUrl = trace?.langfuse_trace_url || trace?.langfuse_url;
  const isExternalLangfuse = traceUrl && traceUrl.startsWith("http");

  return (
    <AnimatePresence>
      {trace && (
        <motion.div
          key="trace-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
        >
          <motion.div
            key="trace-dialog"
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-white/12 bg-[#0D1017] shadow-[0_24px_80px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.08)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#11141C] px-6 py-4">
              <div>
                <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-sky-400">
                  <Activity className="h-3.5 w-3.5 text-emerald-400" />
                  5-Agent LangGraph Execution Trace
                </div>
                <h3 className="mt-1 font-mono text-sm font-bold tabular-nums tracking-normal text-[#F4F4F5]">
                  {trace.grievance_id} · {trace.trace_id}
                </h3>
              </div>

              <div className="flex items-center gap-2.5">
                {isExternalLangfuse && (
                  <a
                    href={traceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/25"
                  >
                    Open Langfuse <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close trace modal"
                  className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>
            </div>

            <div className="max-h-[72vh] overflow-y-auto p-6">
              <div className="relative space-y-4 pl-8">
                {/* Vertical Glowing Connector Rail */}
                <div
                  aria-hidden="true"
                  className="absolute bottom-5 left-3 top-5 w-px bg-gradient-to-b from-emerald-500/70 via-sky-400/50 to-emerald-500/20"
                />

                {(trace.spans || []).map((span, idx) => {
                  const isAlert =
                    span.status === "HUMAN_REVIEW" ||
                    span.status === "SLA_BREACH_RISK" ||
                    span.status === "DUPLICATE_CLUSTER_LINKED";

                  return (
                    <motion.div
                      key={span.span_id || idx}
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: idx * 0.04, duration: 0.2 }}
                      className="relative rounded-xl border border-white/[0.08] bg-[#11141C] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                    >
                      <span
                        className={`absolute -left-8 top-4 flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[11px] font-bold tabular-nums ${
                          isAlert
                            ? "border-amber-400/60 bg-amber-500/20 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.3)]"
                            : "border-emerald-400/60 bg-emerald-500/20 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.28)]"
                        }`}
                      >
                        {idx + 1}
                      </span>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-[#F4F4F5]">
                            {span.agent}
                          </span>
                          <span className="rounded border border-white/10 bg-[#171B26] px-2 py-0.5 font-mono text-[11px] text-sky-300">
                            {span.tool_action}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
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
                            <span className="rounded border border-white/10 bg-[#171B26] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-zinc-200">
                              conf {Number(span.confidence).toFixed(2)}
                            </span>
                          )}

                          <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-zinc-400">
                            <Clock className="h-3 w-3" /> {span.duration_ms}ms
                          </span>
                        </div>
                      </div>

                      <div className="mt-2 font-mono text-[11px] text-zinc-400">
                        POLICY:{" "}
                        <span className="font-semibold text-zinc-200">
                          {span.policy_rule}
                        </span>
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
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
