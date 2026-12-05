import React from "react";
import { Activity, CheckCircle2, Clock, ExternalLink, ShieldAlert, X } from "lucide-react";

export default function TraceModal({ trace, onClose }) {
  if (!trace) return null;

  const traceUrl = trace.langfuse_trace_url || trace.langfuse_url;
  const isExternalLangfuse = traceUrl && traceUrl.startsWith("http");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-6 py-4 text-white">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-indigo-300">
              <Activity className="h-4 w-4" />
              5-Agent LangGraph + Langfuse Observability Trace
            </div>
            <h3 className="mt-1 font-mono text-sm font-semibold">
              {trace.grievance_id} · Trace {trace.trace_id}
            </h3>
          </div>
          <div className="flex items-center gap-3">
            {isExternalLangfuse && (
              <a
                href={traceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Open Langfuse Trace <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="max-h-[72vh] space-y-4 overflow-y-auto p-6">
          {(trace.spans || []).map((span, idx) => {
            const isAlert =
              span.status === "HUMAN_REVIEW" ||
              span.status === "SLA_BREACH_RISK" ||
              span.status === "DUPLICATE_CLUSTER_LINKED";
            return (
              <div
                key={span.span_id || idx}
                className="relative rounded-xl border border-slate-200 bg-slate-50/80 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                      {idx + 1}
                    </span>
                    <span className="font-mono text-sm font-bold text-slate-900">
                      {span.agent}
                    </span>
                    <span className="rounded-md bg-slate-200 px-2 py-0.5 font-mono text-xs text-slate-700">
                      {span.tool_action}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        isAlert
                          ? "bg-amber-100 text-amber-800"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {isAlert ? (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      {span.status}
                    </span>
                    {span.confidence !== null && span.confidence !== undefined && (
                      <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-xs font-semibold text-indigo-700">
                        conf: {Number(span.confidence).toFixed(2)}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-500">
                      <Clock className="h-3 w-3" /> {span.duration_ms}ms
                    </span>
                  </div>
                </div>

                <div className="mt-2 text-xs font-medium text-slate-600">
                  Policy Rule:{" "}
                  <span className="font-mono text-slate-800">
                    {span.policy_rule}
                  </span>
                </div>

                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Inputs
                    </div>
                    <pre className="overflow-x-auto font-mono text-[11px] text-slate-700">
                      {JSON.stringify(span.input_summary, null, 2)}
                    </pre>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Structured Outputs
                    </div>
                    <pre className="overflow-x-auto font-mono text-[11px] text-slate-700">
                      {JSON.stringify(span.output_summary, null, 2)}
                    </pre>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
