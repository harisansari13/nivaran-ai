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
import { CIVIC_EASE } from "./ui/Primitives";

function CollapsiblePayload({ title, data }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-600 hover:text-slate-900"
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
            transition={{ duration: 0.18, ease: CIVIC_EASE }}
            className="overflow-hidden border-t border-slate-200"
          >
            <pre className="overflow-x-auto bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-700">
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
          transition={{ duration: 0.2, ease: CIVIC_EASE }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-sm"
        >
          <motion.div
            key="trace-dialog"
            initial={{ opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-4">
              <div>
                <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-700">
                  <Activity className="h-3.5 w-3.5 text-emerald-600" />
                  5-Agent LangGraph Execution Trace
                </div>
                <h3 className="mt-1 font-mono text-sm font-bold tabular-nums tracking-normal text-slate-900">
                  {trace.grievance_id} · {trace.trace_id}
                </h3>
              </div>

              <div className="flex items-center gap-2.5">
                {isExternalLangfuse && (
                  <a
                    href={traceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 transition hover:bg-sky-100"
                  >
                    Open Langfuse <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close trace modal"
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>
            </div>

            <div className="max-h-[72vh] overflow-y-auto bg-white p-6">
              <div className="relative space-y-4 pl-8">
                {/* Connected Emerald / Sky Vertical Timeline */}
                <div
                  aria-hidden="true"
                  className="absolute bottom-5 left-3 top-5 w-0.5 bg-gradient-to-b from-emerald-500 via-sky-500 to-emerald-200"
                />

                {(trace.spans || []).map((span, idx) => {
                  const isAlert =
                    span.status === "HUMAN_REVIEW" ||
                    span.status === "SLA_BREACH_RISK" ||
                    span.status === "DUPLICATE_CLUSTER_LINKED";

                  return (
                    <motion.div
                      key={span.span_id || idx}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        delay: idx * 0.04,
                        duration: 0.22,
                        ease: CIVIC_EASE,
                      }}
                      className="relative rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
                    >
                      <span
                        className={`absolute -left-8 top-4 flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[11px] font-bold tabular-nums ${
                          isAlert
                            ? "border-amber-300 bg-amber-50 text-amber-800"
                            : "border-emerald-300 bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        {idx + 1}
                      </span>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-slate-900">
                            {span.agent}
                          </span>
                          <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-medium text-sky-800">
                            {span.tool_action}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
                              isAlert
                                ? "border-amber-200 bg-amber-50 text-amber-800"
                                : "border-emerald-200 bg-emerald-50 text-emerald-800"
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
                            <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-slate-700">
                              conf {Number(span.confidence).toFixed(2)}
                            </span>
                          )}

                          <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-slate-500">
                            <Clock className="h-3 w-3" /> {span.duration_ms}ms
                          </span>
                        </div>
                      </div>

                      <div className="mt-2 font-mono text-[11px] text-slate-500">
                        POLICY:{" "}
                        <span className="font-semibold text-slate-800">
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
