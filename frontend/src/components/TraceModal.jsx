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
    <div className="rounded-lg border border-zinc-200/90 bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-500 hover:text-[#111315]"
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
            className="overflow-hidden border-t border-zinc-100"
          >
            <pre className="overflow-x-auto bg-[#FAF9F6] p-3 font-mono text-[11px] leading-relaxed text-zinc-700">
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111315]/55 p-4 backdrop-blur-sm"
        >
          <motion.div
            key="trace-dialog"
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-zinc-300 bg-[#FAF9F6] shadow-2xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-[#111315] px-6 py-4 text-[#FAF9F6]">
              <div>
                <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-400">
                  <Activity className="h-3.5 w-3.5" />
                  5-Agent LangGraph Execution Trace
                </div>
                <h3 className="mt-1 font-mono text-sm font-bold tabular-nums tracking-normal">
                  {trace.grievance_id} · {trace.trace_id}
                </h3>
              </div>

              <div className="flex items-center gap-2.5">
                {isExternalLangfuse && (
                  <a
                    href={traceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
                  >
                    Open Langfuse <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close trace modal"
                  className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>
            </div>

            <div className="max-h-[72vh] overflow-y-auto p-6">
              <div className="relative space-y-4 pl-7">
                {/* Vertical Timeline Rail */}
                <div
                  aria-hidden="true"
                  className="absolute bottom-4 left-3 top-4 w-px bg-zinc-300"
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
                      className="relative rounded-xl border border-zinc-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(17,19,21,0.03)]"
                    >
                      <span
                        className={`absolute -left-7 top-4 flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[11px] font-bold tabular-nums ${
                          isAlert
                            ? "border-amber-400 bg-amber-50 text-amber-900"
                            : "border-[#111315] bg-[#111315] text-[#FAF9F6]"
                        }`}
                      >
                        {idx + 1}
                      </span>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-[#111315]">
                            {span.agent}
                          </span>
                          <span className="rounded border border-zinc-200 bg-[#F3F2EE] px-2 py-0.5 font-mono text-[11px] text-zinc-700">
                            {span.tool_action}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
                              isAlert
                                ? "border-amber-300 bg-amber-50 text-amber-900"
                                : "border-emerald-300 bg-emerald-50 text-emerald-900"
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
                            <span className="rounded border border-zinc-200 bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-zinc-800">
                              conf {Number(span.confidence).toFixed(2)}
                            </span>
                          )}

                          <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-zinc-500">
                            <Clock className="h-3 w-3" /> {span.duration_ms}ms
                          </span>
                        </div>
                      </div>

                      <div className="mt-2 font-mono text-[11px] text-zinc-500">
                        POLICY:{" "}
                        <span className="font-semibold text-zinc-800">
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
