import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { EASE_SMOOTH, SPRING_SNAPPY } from "../../lib/motion";

export const CIVIC_EASE = EASE_SMOOTH;

/**
 * Centered Mist-Slate tab bar with solid Sovereign Emerald sliding pill.
 */
export function SpotlightNavbar({ tabs, activeTab, onSelect }) {
  return (
    <nav
      aria-label="Primary Workspace Navigation"
      className="relative flex flex-wrap items-center gap-1 rounded-full border border-[#CBD8D2] bg-[#E3ECE8] p-1"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelect(tab.id)}
            className={`relative z-10 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold tracking-normal transition-colors duration-150 ${
              isActive
                ? "text-white"
                : "text-slate-700 hover:text-slate-950"
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="nav-active-pill"
                transition={SPRING_SNAPPY}
                className="absolute inset-0 -z-10 rounded-full bg-emerald-700 shadow-sm"
              />
            )}
            <Icon
              className={`h-3.5 w-3.5 shrink-0 ${
                isActive ? "text-white" : "text-slate-600"
              }`}
            />
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null && (
              <span
                className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                  isActive
                    ? "border-white/25 bg-white/20 text-white"
                    : "border-[#CBD8D2] bg-white text-slate-800"
                }`}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

/**
 * Skiper UI Dynamic Island live status pill with GPU pulse & vertical flip count transition.
 */
export function DynamicIslandStatus({ health, activeReviewCount }) {
  const [open, setOpen] = useState(false);
  const isHealthy = health?.status === "healthy";
  const dbLabel =
    health?.database_backend === "supabase_pgvector"
      ? "pgvector"
      : health?.database_backend || "connecting";
  const modelLabel = health?.gemini_enabled ? "Gemini 2.5" : "Offline NLP";

  return (
    <div
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-900 shadow-2xs transition-colors duration-150 hover:border-emerald-300 hover:bg-emerald-100/70"
        title={`${modelLabel} · ${dbLabel}`}
      >
        <span className="relative flex h-2 w-2 shrink-0">
          {isHealthy && (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10B981] opacity-75" />
          )}
          <span
            className={`relative inline-flex h-2 w-2 rounded-full ${
              isHealthy ? "bg-[#10B981]" : "bg-amber-500"
            }`}
          />
        </span>
        <span className="inline-flex items-center gap-1 tracking-normal">
          <span>Live · Review:</span>
          <span className="relative inline-flex h-4 min-w-[1ch] items-center justify-center overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              <motion.strong
                key={activeReviewCount}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: EASE_SMOOTH }}
                className="font-mono font-bold tabular-nums"
              >
                {activeReviewCount}
              </motion.strong>
            </AnimatePresence>
          </span>
        </span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: EASE_SMOOTH }}
            className="pointer-events-none absolute right-0 top-full z-40 mt-2 whitespace-nowrap rounded-lg border border-[#CBD8D2] bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-md"
          >
            {modelLabel} · {dbLabel}
            {health?.langfuse_enabled ? " · Langfuse" : ""}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Sovereign Emerald gradient primary CTAs (with GPU sheen sweep) & crisp Slate/Tinted secondary controls.
 */
export function DisplacementButton({
  children,
  variant = "primary",
  className = "",
  disabled = false,
  ...props
}) {
  const isPrimary = variant === "primary" || variant === "emerald";
  const variants = {
    primary:
      "btn-sheen bg-gradient-to-r from-[#047857] to-[#0F766E] hover:from-[#065F46] hover:to-[#115E59] text-white border border-[#047857] shadow-[0_4px_14px_rgba(4,120,87,0.28)] font-semibold",
    emerald:
      "btn-sheen bg-gradient-to-r from-[#047857] to-[#0F766E] hover:from-[#065F46] hover:to-[#115E59] text-white border border-[#047857] shadow-[0_4px_14px_rgba(4,120,87,0.28)] font-semibold",
    slate:
      "bg-[#0F172A] hover:bg-slate-800 text-white border border-[#0F172A] shadow-sm font-semibold",
    secondary:
      "bg-white text-slate-800 border border-[#CBD5E1] hover:border-slate-400 hover:bg-[#F4F7F6] font-semibold",
    cyan:
      "bg-[#F4F7F6] text-slate-800 border border-[#CBD5E1] hover:border-emerald-500 hover:bg-white font-semibold",
    danger:
      "bg-rose-600 text-white border border-rose-600 hover:bg-rose-700 shadow-sm font-semibold",
    dangerOutline:
      "bg-rose-50 text-rose-800 border border-rose-300 hover:bg-rose-100 hover:border-rose-400 font-semibold",
  };

  return (
    <motion.button
      whileHover={disabled || isPrimary ? undefined : { y: -1 }}
      whileTap={disabled ? undefined : { scale: 0.985, y: 0 }}
      transition={{ duration: 0.14, ease: EASE_SMOOTH }}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold tracking-normal transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
        variants[variant] || variants.primary
      } ${className}`}
      {...props}
    >
      {children}
    </motion.button>
  );
}

/**
 * GPU-composited kinetic bar loader.
 */
export function KineticLoader({ label = "Processing" }) {
  return (
    <motion.span
      initial={{ opacity: 0, y: 3 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: EASE_SMOOTH }}
      className="inline-flex items-center gap-2"
    >
      <span className="inline-flex items-end gap-0.5">
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            animate={{ scaleY: [0.45, 1, 0.45], opacity: [0.55, 1, 0.55] }}
            transition={{
              duration: 0.72,
              repeat: Infinity,
              delay: i * 0.14,
              ease: "easeInOut",
            }}
            className="h-3 w-0.5 origin-bottom rounded-full bg-current"
          />
        ))}
      </span>
      <span>{label}</span>
    </motion.span>
  );
}

/**
 * High-contrast Semantic Status Badge.
 */
export function StatusBadge({ status, icon: Icon }) {
  const s = (status || "").toUpperCase();
  const styles = {
    AUTO_RESOLVED: "bg-emerald-100 text-emerald-800 border-emerald-300",
    RESOLVED: "bg-emerald-100 text-emerald-800 border-emerald-300",
    DISPATCHED: "bg-emerald-100 text-emerald-800 border-emerald-300",
    HUMAN_REVIEW: "bg-amber-100 text-amber-900 border-amber-300",
    DISPUTED_REOPENED: "bg-rose-100 text-rose-800 border-rose-300",
    SENSITIVE: "bg-rose-100 text-rose-800 border-rose-300",
    "IDENTITY HIDDEN": "bg-rose-50 text-rose-800 border-rose-300",
    IN_PROGRESS: "bg-teal-100 text-teal-900 border-teal-300",
    OPEN: "bg-slate-100 text-slate-800 border-slate-300",
  };
  const dotColors = {
    AUTO_RESOLVED: "bg-emerald-700",
    RESOLVED: "bg-emerald-700",
    DISPATCHED: "bg-emerald-700",
    HUMAN_REVIEW: "bg-amber-700",
    DISPUTED_REOPENED: "bg-rose-700",
    SENSITIVE: "bg-rose-700",
    "IDENTITY HIDDEN": "bg-rose-700",
    IN_PROGRESS: "bg-teal-700",
    OPEN: "bg-slate-600",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide tabular-nums ${
        styles[s] || "border-slate-300 bg-slate-100 text-slate-700"
      }`}
    >
      {Icon ? (
        <Icon className="h-3 w-3 shrink-0" />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${dotColors[s] || "bg-slate-600"}`} />
      )}
      {status}
    </span>
  );
}

/**
 * Refined Civic Emerald Page Header Banner shared across all 3 workspace tabs.
 */
export function PageHeaderBanner({
  icon: Icon,
  titleLead,
  titleAccent,
  subtitle,
  rightSlot,
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: EASE_SMOOTH }}
      className="relative overflow-hidden rounded-2xl border border-[#C2DBD0] bg-gradient-to-r from-white via-[#F6FBF8] to-[#E6F4EE] px-6 py-5 shadow-[0_2px_10px_rgba(4,120,87,0.06)]"
    >
      <div
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b from-[#047857] via-[#0F766E] to-[#10B981]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-0 h-32 w-64 bg-[radial-gradient(circle_at_top_right,rgba(16,185,129,0.14),transparent_70%)]"
      />

      <div className="relative flex flex-col gap-4 pl-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-4 sm:items-center">
          {Icon && (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
              <Icon className="h-5 w-5" />
            </div>
          )}
          <div>
            <h2 className="font-display text-2xl font-bold leading-tight tracking-[-0.02em] text-slate-900 sm:text-[28px]">
              {titleLead}{" "}
              <span className="text-emerald-700">{titleAccent}</span>
            </h2>
            {subtitle && (
              <p className="mt-1 text-sm font-medium text-slate-600">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        {rightSlot && (
          <div className="relative flex shrink-0 items-center self-start lg:self-center">
            {rightSlot}
          </div>
        )}
      </div>
    </motion.div>
  );
}
