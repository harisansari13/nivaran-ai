import React, { useCallback, useEffect, useState } from "react";
import { Bell, Clock, Play, RotateCcw, ShieldAlert } from "lucide-react";
import { api } from "../api";
import { IS_DEMO_MODE } from "../config";

export default function SimulatedClockBar({ onClockChange }) {
  const [clock, setClock] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const loadClock = useCallback(async () => {
    try {
      const data = await api.getClock();
      setClock(data);
    } catch {
      // Ignore transient offline errors
    }
  }, []);

  useEffect(() => {
    if (IS_DEMO_MODE) {
      loadClock();
    }
  }, [loadClock]);

  if (!IS_DEMO_MODE) return null;

  const handleAdvance = async ({ hours = 0, days = 0 }) => {
    setBusy(true);
    setNotice("");
    try {
      const res = await api.advanceClock({ hours, days });
      setClock(res.clock);
      const escCount = res.escalation_check?.escalated_count ?? 0;
      setNotice(
        escCount > 0
          ? `Clock advanced. ${escCount} case(s) escalated.`
          : "Clock advanced. No new SLA breaches."
      );
      onClockChange?.(res);
    } catch (err) {
      setNotice(err.message || "Unable to advance clock.");
    } finally {
      setBusy(false);
    }
  };

  const handleRunCheck = async () => {
    setBusy(true);
    setNotice("");
    try {
      const res = await api.runEscalationsCheck();
      setClock(res.clock);
      setNotice(
        res.escalated_count > 0
          ? `SLA check: ${res.escalated_count} case(s) escalated.`
          : "SLA check complete (idempotent — 0 duplicates)."
      );
      onClockChange?.(res);
    } catch (err) {
      setNotice(err.message || "SLA check failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleSilenceCheck = async () => {
    setBusy(true);
    setNotice("");
    try {
      const res = await api.checkSilentCitizens(24);
      setNotice(
        res.reminders_sent_count > 0
          ? `Sent ${res.reminders_sent_count} reminder(s). 0 auto-closed (silence ≠ resolution).`
          : "No silent citizens overdue (0 auto-closed)."
      );
      onClockChange?.(res);
    } catch (err) {
      setNotice(err.message || "Silence check failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    setNotice("");
    try {
      const res = await api.resetClock();
      setClock(res.clock);
      setNotice("Clock reset to live time.");
      onClockChange?.(res);
    } catch (err) {
      setNotice(err.message || "Reset failed.");
    } finally {
      setBusy(false);
    }
  };

  const formatted = clock?.simulated_now
    ? new Date(clock.simulated_now).toLocaleString()
    : "Loading...";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0E0F21] px-4 py-2.5 shadow-[0_8px_24px_-14px_rgba(0,0,0,0.65)]">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#111226] text-white">
          <Clock className="h-3.5 w-3.5" />
        </span>
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Simulated Clock
            </span>
            {clock?.is_simulated && (
              <span className="rounded border border-amber-500/30 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                +{clock.offset_hours}h
              </span>
            )}
          </div>
          <div className="font-mono text-xs font-semibold tabular-nums text-white">
            {formatted}
          </div>
        </div>
        {notice && (
          <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#111226] px-2.5 py-1 text-[11px] font-medium text-slate-200">
            <ShieldAlert className="h-3 w-3 text-emerald-300" />
            {notice}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {[
          { label: "+24h", hours: 24, days: 0 },
          { label: "+48h", hours: 48, days: 0 },
          { label: "+5d", hours: 0, days: 5 },
        ].map((btn) => (
          <button
            key={btn.label}
            type="button"
            disabled={busy}
            onClick={() => handleAdvance({ hours: btn.hours, days: btn.days })}
            className="h-8 rounded-lg border border-white/[0.08] bg-[#111226] px-2.5 font-mono text-[11px] font-semibold text-white transition-colors hover:border-emerald-500/50 hover:bg-[#1B1E3B] disabled:opacity-50"
          >
            {btn.label}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={handleRunCheck}
          className="inline-flex h-8 items-center gap-1 rounded-lg bg-violet-600 px-3 text-[11px] font-semibold text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
        >
          <Play className="h-3 w-3" />
          Run SLA Check
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={handleSilenceCheck}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111226] px-2.5 text-xs font-semibold text-white transition-colors hover:border-emerald-500/50 hover:bg-[#1B1E3B] disabled:opacity-50"
        >
          <Bell className="h-3.5 w-3.5 text-emerald-300" />
          Check Silent Citizens
        </button>
        <button
          type="button"
          disabled={busy || !clock?.is_simulated}
          onClick={handleReset}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/12 bg-[#0E0F21] px-2.5 text-xs font-semibold text-white transition-colors hover:border-purple-400/50 hover:bg-[#111226] disabled:border-white/[0.08] disabled:text-slate-400 disabled:opacity-65"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset
        </button>
      </div>
    </div>
  );
}
