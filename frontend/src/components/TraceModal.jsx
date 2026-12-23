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
import { EASE_SMOOTH, SPRING_SNAPPY } from "../lib/motion";

function CollapsiblePayload({ title, data }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-[#36415A]/20 bg-[#F7FAFB]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] font-semibold text-[#36415A] transition-colors duration-150 hover:bg-[#9ED3DC]/20"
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
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: EASE_SMOOTH }}
            className="border-t border-[#36415A]/15"
          >
            <pre className="overflow-x-auto bg-white p-3 font-mono text-[11px] leading-relaxed text-[#36415A]">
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
          transition={{ duration: 0.18, ease: EASE_SMOOTH }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#36415A]/45 p-4 backdrop-blur-sm"
        >
          <motion.div
            key="trace-dialog"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={SPRING_SNAPPY}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-[#36415A]/20 bg-white shadow-2xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#36415A]/20 bg-[#36415A] px-6 py-4 text-white">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-[#9ED3DC]">
                  <Activity className="h-3.5 w-3.5" />
                  5-Agent LangGraph Execution Trace
                </div>
                <h3 className="mt-1 font-mono text-sm font-bold tabular-nums tracking-normal text-white">
                  {trace.grievance_id} · {trace.trace_id}
                </h3>
              </div>

              <div className="flex items-center gap-2.5">
                {isExternalLangfuse && (
                  <a
                    href={traceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-white/25"
                  >
                    Open Langfuse <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close trace modal"
                  className="rounded-lg border border-white/25 bg-white/15 p-1.5 text-white transition-colors duration-150 hover:bg-white/25"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>
            </div>

            <div className="max-h-[72vh] overflow-y-auto bg-[#FCFEFE] p-6">
              <div className="relative space-y-4 pl-8">
                <div
                  aria-hidden="true"
                  className="absolute bottom-5 left-3 top-5 w-0.5 bg-[#36415A]/20"
                />

                {(trace.spans || []).map((span, idx) => {
                  const isAlert =
                    span.status === "HUMAN_REVIEW" ||
                    span.status === "SLA_BREACH_RISK" ||
                    span.status === "DUPLICATE_CLUSTER_LINKED";

                  return (
                    <motion.div
                      key={span.span_id || idx}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        delay: idx * 0.04,
                        duration: 0.22,
                        ease: EASE_SMOOTH,
                      }}
                      className="relative rounded-xl border border-[#36415A]/20 bg-white p-4 shadow-2xs"
                    >
                      <span
                        className={`absolute -left-8 top-4 flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[11px] font-bold tabular-nums ${
                          isAlert
                            ? "border-amber-300 bg-amber-50 text-[#B45309]"
                            : "border-[#36415A] bg-[#36415A] text-white"
                        }`}
                      >
                        {idx + 1}
                      </span>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-[#36415A]">
                            {span.agent}
                          </span>
                          <span className="rounded border border-[#9ED3DC] bg-[#9ED3DC]/30 px-2 py-0.5 font-mono text-[11px] font-medium text-[#36415A]">
                            {span.tool_action}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                              isAlert
                                ? "border-amber-300 bg-amber-50 text-[#B45309]"
                                : "border-[#2A835F]/35 bg-[#2A835F]/10 text-[#2A835F]"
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
                            <span className="rounded border border-[#36415A]/20 bg-[#F7FAFB] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#36415A]">
                              conf {Number(span.confidence).toFixed(2)}
                            </span>
                          )}

                          <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-[#36415A]/70">
                            <Clock className="h-3 w-3" /> {span.duration_ms}ms
                          </span>
                        </div>
                      </div>

                      <div className="mt-2 text-[11px] text-[#36415A]/75">
                        Policy:{" "}
                        <span className="font-mono font-semibold text-[#36415A]">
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
