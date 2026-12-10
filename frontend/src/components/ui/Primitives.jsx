import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

export const CIVIC_EASE = [0.22, 1, 0.36, 1];

/**
 * Centered soft-sand tab bar with smooth Framer Motion layoutId pill.
 */
export function SpotlightNavbar({ tabs, activeTab, onSelect }) {
  return (
    <nav
      aria-label="Primary Workspace Navigation"
      className="relative flex flex-wrap items-center gap-1 rounded-full border border-[#E7E5E0] bg-[#ECEAE3] p-1"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelect(tab.id)}
            className={`relative z-10 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold tracking-normal transition-colors ${
              isActive
                ? "text-[#182230]"
                : "text-[#57534E] hover:text-[#182230]"
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="nav-spotlight-pill"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute inset-0 -z-10 rounded-full bg-white shadow-sm"
              />
            )}
            <Icon
              className={`h-3.5 w-3.5 shrink-0 ${
                isActive ? "text-[#0F766E]" : "text-[#57534E]"
              }`}
            />
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null && (
              <span
                className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                  isActive
                    ? "border-[#E7E5E0] bg-[#F2F1EC] text-[#182230]"
                    : "border-[#E7E5E0] bg-white/80 text-[#57534E]"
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
 * Refined light status pill showing live review count with hover/click telemetry tooltip.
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
        className="inline-flex items-center gap-2 rounded-full border border-[#E7E5E0] bg-white px-3.5 py-1.5 text-xs font-medium text-[#182230] shadow-[0_1px_2px_rgba(24,34,48,0.04)] transition-colors hover:border-[#D6D3CD]"
        title={`${modelLabel} · ${dbLabel}`}
      >
        <span className="relative flex h-2 w-2 shrink-0">
          {isHealthy && (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
          )}
          <span
            className={`relative inline-flex h-2 w-2 rounded-full ${
              isHealthy ? "bg-emerald-600" : "bg-amber-500"
            }`}
          />
        </span>
        <span className="tracking-normal">
          Live · Review:{" "}
          <strong className="font-mono font-semibold tabular-nums">
            {activeReviewCount}
          </strong>
        </span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: CIVIC_EASE }}
            className="pointer-events-none absolute right-0 top-full z-40 mt-2 whitespace-nowrap rounded-lg border border-[#E7E5E0] bg-white px-3 py-1.5 text-[11px] font-medium text-[#57534E] shadow-md"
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
 * Authoritative Deep Civic Slate primary CTA & clean Warm Porcelain secondary buttons.
 */
export function DisplacementButton({
  children,
  variant = "primary",
  className = "",
  disabled = false,
  ...props
}) {
  const variants = {
    primary:
      "bg-[#182230] hover:bg-[#0F172A] text-white border border-[#182230] shadow-sm font-semibold",
    secondary:
      "bg-white text-[#182230] border border-[#E7E5E0] hover:border-[#CFCBC2] hover:bg-[#F2F1EC]",
    emerald:
      "bg-emerald-700 hover:bg-emerald-800 text-white border border-emerald-700 shadow-sm font-semibold",
    cyan:
      "bg-[#F2F1EC] text-[#182230] border border-[#E7E5E0] hover:border-[#0F766E]/40 hover:bg-white",
    danger:
      "bg-rose-600 text-white border border-rose-600 hover:bg-rose-700 shadow-sm font-semibold",
    dangerOutline:
      "bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100 hover:border-rose-300",
  };

  return (
    <motion.button
      whileHover={disabled ? undefined : { y: -1.5 }}
      whileTap={disabled ? undefined : { scale: 0.985, y: 0 }}
      transition={{ duration: 0.16, ease: CIVIC_EASE }}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold tracking-normal transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        variants[variant] || variants.primary
      } ${className}`}
      {...props}
    >
      {children}
    </motion.button>
  );
}

/**
 * Minimal kinetic bar loader.
 */
export function KineticLoader({ label = "Processing" }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="inline-flex items-end gap-0.5">
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            animate={{ scaleY: [0.45, 1, 0.45], opacity: [0.55, 1, 0.55] }}
            transition={{
              duration: 0.75,
              repeat: Infinity,
              delay: i * 0.14,
              ease: "easeInOut",
            }}
            className="h-3 w-0.5 origin-bottom rounded-full bg-current"
          />
        ))}
      </span>
      <span>{label}</span>
    </span>
  );
}

/**
 * Clean light animated tooltip.
 */
export function AnimatedTooltip({ content, children }) {
  const [open, setOpen] = useState(false);

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      {children}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={{ duration: 0.15, ease: CIVIC_EASE }}
            className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-2 w-60 -translate-x-1/2 rounded-lg border border-[#E7E5E0] bg-[#182230] px-3 py-2 text-[11px] font-normal leading-snug text-white shadow-lg"
          >
            {content}
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  );
}

/**
 * Semantic Status Badge — Emerald, Amber, and Rose reserved strictly for real status indicators.
 */
export function StatusBadge({ status, icon: Icon }) {
  const s = (status || "").toUpperCase();
  const styles = {
    AUTO_RESOLVED: "bg-emerald-50 text-emerald-800 border-emerald-200",
    RESOLVED: "bg-emerald-50 text-emerald-800 border-emerald-200",
    DISPATCHED: "bg-emerald-50 text-emerald-800 border-emerald-200",
    HUMAN_REVIEW: "bg-amber-50 text-amber-800 border-amber-200",
    DISPUTED_REOPENED: "bg-rose-50 text-rose-800 border-rose-200",
    SENSITIVE: "bg-rose-50 text-rose-800 border-rose-200",
    "IDENTITY HIDDEN": "bg-[#F2F1EC] text-[#182230] border-[#E7E5E0]",
    IN_PROGRESS: "bg-[#F2F1EC] text-[#0F766E] border-[#E7E5E0]",
    OPEN: "bg-[#F2F1EC] text-[#57534E] border-[#E7E5E0]",
  };
  const dotColors = {
    AUTO_RESOLVED: "bg-emerald-600",
    RESOLVED: "bg-emerald-600",
    DISPATCHED: "bg-emerald-600",
    HUMAN_REVIEW: "bg-amber-600",
    DISPUTED_REOPENED: "bg-rose-600",
    SENSITIVE: "bg-rose-600",
    "IDENTITY HIDDEN": "bg-[#182230]",
    IN_PROGRESS: "bg-[#0F766E]",
    OPEN: "bg-[#57534E]",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide tabular-nums ${
        styles[s] || "border-[#E7E5E0] bg-[#F2F1EC] text-[#57534E]"
      }`}
    >
      {Icon ? (
        <Icon className="h-3 w-3 shrink-0" />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${dotColors[s] || "bg-[#57534E]"}`} />
      )}
      {status}
    </span>
  );
}
