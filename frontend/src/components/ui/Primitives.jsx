import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

export const CIVIC_EASE = [0.22, 1, 0.36, 1];

/**
 * Vengeance UI Spotlight Tab Bar (Civic Light Edition) with Framer Motion layoutId pill.
 */
export function SpotlightNavbar({ tabs, activeTab, onSelect }) {
  const [hoverPos, setHoverPos] = useState({ x: 0, y: 0, active: false });

  return (
    <nav
      aria-label="Primary Workspace Navigation"
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        setHoverPos({
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          active: true,
        });
      }}
      onMouseLeave={() => setHoverPos((prev) => ({ ...prev, active: false }))}
      className="relative flex flex-wrap items-center gap-1 rounded-full border border-slate-200/80 bg-slate-100 p-1"
    >
      {hoverPos.active && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full transition-opacity duration-200"
          style={{
            background: `radial-gradient(130px circle at ${hoverPos.x}px ${hoverPos.y}px, rgba(5,150,105,0.09), transparent 70%)`,
          }}
        />
      )}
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
                ? "text-slate-900"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="nav-spotlight-pill"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute inset-0 -z-10 rounded-full border border-slate-200/70 bg-white shadow-sm"
              />
            )}
            <Icon
              className={`h-3.5 w-3.5 shrink-0 ${
                isActive ? "text-emerald-700" : "text-slate-500"
              }`}
            />
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null && (
              <span
                className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                  isActive
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-white/80 text-slate-700"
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
 * Skiper UI Dynamic Island live status pill (High-contrast slate-900 pill).
 */
export function DynamicIslandStatus({ health, activeReviewCount }) {
  const [expanded, setExpanded] = useState(false);
  const isHealthy = health?.status === "healthy";
  const dbLabel =
    health?.database_backend === "supabase_pgvector"
      ? "pgvector"
      : health?.database_backend || "connecting";
  const modelLabel = health?.gemini_enabled ? "Gemini 2.5" : "Offline NLP";

  return (
    <motion.button
      type="button"
      onClick={() => setExpanded((v) => !v)}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      layout
      transition={{ type: "spring", stiffness: 380, damping: 30 }}
      className="relative flex items-center gap-2.5 overflow-hidden rounded-full border border-slate-800 bg-slate-900 px-3.5 py-1.5 text-[11px] font-medium text-white shadow-sm"
      title="Live Pipeline Telemetry"
    >
      <span className="relative flex h-2 w-2 shrink-0">
        {isHealthy && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
        )}
        <span
          className={`relative inline-flex h-2 w-2 rounded-full ${
            isHealthy ? "bg-emerald-400" : "bg-amber-400"
          }`}
        />
      </span>

      <span className="font-mono tracking-normal tabular-nums text-white">
        {isHealthy ? modelLabel : "Syncing..."}
      </span>

      <span className="h-3 w-px bg-white/20" />

      <span className="font-mono text-sky-300 tabular-nums">{dbLabel}</span>

      <span className="h-3 w-px bg-white/20" />

      <span className="font-mono text-slate-300 tabular-nums">
        Review:{" "}
        <strong className="font-bold text-emerald-400">
          {activeReviewCount}
        </strong>
      </span>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.span
            key="island-extra"
            initial={{ opacity: 0, width: 0 }}
            animate={{ opacity: 1, width: "auto" }}
            exit={{ opacity: 0, width: 0 }}
            transition={{ duration: 0.18, ease: CIVIC_EASE }}
            className="hidden items-center gap-2 overflow-hidden whitespace-nowrap font-mono text-[10px] text-slate-400 sm:inline-flex"
          >
            <span className="h-3 w-px bg-white/20" />
            <span>{health?.langfuse_enabled ? "Langfuse Live" : "Local Trace"}</span>
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

/**
 * Vengeance UI displacement button (Deep Civic Emerald primary CTA & clean light variants).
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
      "bg-emerald-700 hover:bg-emerald-800 text-white border border-emerald-700 shadow-sm font-semibold",
    secondary:
      "bg-white text-slate-800 border border-slate-300 hover:border-slate-400 hover:bg-slate-50 shadow-2xs",
    emerald:
      "bg-emerald-700 hover:bg-emerald-800 text-white border border-emerald-700 shadow-sm font-semibold",
    cyan:
      "bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-100 hover:border-sky-300",
    danger:
      "bg-rose-600 text-white border border-rose-600 hover:bg-rose-700 shadow-sm font-semibold",
    dangerOutline:
      "bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100 hover:border-rose-300",
  };

  return (
    <motion.button
      whileHover={disabled ? undefined : { y: -1 }}
      whileTap={disabled ? undefined : { scale: 0.985, y: 0 }}
      transition={{ duration: 0.14, ease: CIVIC_EASE }}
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
 * Vengeance UI kinetic bar loader.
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
 * Vengeance UI animated tooltip.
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
            className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-2 w-60 -translate-x-1/2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-[11px] font-normal leading-snug text-white shadow-xl"
          >
            {content}
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  );
}

/**
 * Semantic Light-Mode Pill Badge.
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
    "IDENTITY HIDDEN": "bg-sky-50 text-sky-800 border-sky-200",
    IN_PROGRESS: "bg-sky-50 text-sky-800 border-sky-200",
    OPEN: "bg-slate-100 text-slate-700 border-slate-200",
  };
  const dotColors = {
    AUTO_RESOLVED: "bg-emerald-600",
    RESOLVED: "bg-emerald-600",
    DISPATCHED: "bg-emerald-600",
    HUMAN_REVIEW: "bg-amber-600",
    DISPUTED_REOPENED: "bg-rose-600",
    SENSITIVE: "bg-rose-600",
    "IDENTITY HIDDEN": "bg-sky-600",
    IN_PROGRESS: "bg-sky-600",
    OPEN: "bg-slate-500",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider tabular-nums ${
        styles[s] || "border-slate-200 bg-slate-50 text-slate-700"
      }`}
    >
      {Icon ? (
        <Icon className="h-3 w-3 shrink-0" />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${dotColors[s] || "bg-slate-500"}`} />
      )}
      {status}
    </span>
  );
}
