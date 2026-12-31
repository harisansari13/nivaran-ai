import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { EASE_SMOOTH, SPRING_SNAPPY } from "../../lib/motion";

export const CIVIC_EASE = EASE_SMOOTH;

/**
 * Cosmic Dark pill navbar with gradient active highlight.
 */
export function SpotlightNavbar({ tabs, activeTab, onSelect, borderless = false }) {
  return (
    <nav
      aria-label="Primary Workspace Navigation"
      className={`relative flex flex-nowrap items-center gap-1 rounded-full p-1 ${
        borderless
          ? "border border-transparent bg-transparent"
          : "border border-white/10 bg-white/[0.04]"
      }`}
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        const iconClass = `shrink-0 ${
          isActive ? "text-white" : "text-slate-400"
        }`;

        return (
          <button
            key={tab.id}
            type="button"
            onMouseEnter={() => tab.onHover?.()}
            onClick={() => onSelect(tab.id)}
            className={`relative z-10 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold tracking-normal transition-colors duration-150 ${
              isActive
                ? "text-white"
                : "text-slate-300 hover:text-white"
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="nav-active-pill"
                transition={SPRING_SNAPPY}
                className="absolute inset-0 -z-10 rounded-full border border-white/15 bg-white/[0.12] shadow-[0_0_18px_rgba(168,85,247,0.22)]"
              />
            )}
            {tab.renderIcon ? (
              tab.renderIcon({ className: iconClass })
            ) : (
              <Icon className={`h-3.5 w-3.5 ${iconClass}`} />
            )}
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null ? (
              <span
                title={tab.badgeTitle || "Pending items"}
                className="rounded-full border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums text-white"
              >
                {tab.badge}
              </span>
            ) : tab.badgeDot ? (
              <span
                title={tab.badgeTitle || "Sign in to view pending reviews"}
                aria-label={tab.badgeTitle || "Officer sign-in required"}
                className="h-2 w-2 rounded-full bg-violet-400 ring-1 ring-white/30"
              />
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}

/**
 * Dynamic Island live status pill rendered inside the Officer Panel header.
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
        className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3.5 py-1.5 text-xs font-semibold text-slate-100 transition-colors duration-150 hover:border-purple-400/40 hover:bg-white/[0.1]"
        title={`${modelLabel} · ${dbLabel}`}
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
        <span className="inline-flex items-center gap-1 tracking-normal">
          {activeReviewCount !== null && activeReviewCount !== undefined ? (
            <>
              <span>Live · Review:</span>
              <span className="relative inline-flex h-4 min-w-[1ch] items-center justify-center overflow-hidden">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.strong
                    key={activeReviewCount}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16, ease: EASE_SMOOTH }}
                    className="font-mono font-bold tabular-nums text-white"
                  >
                    {activeReviewCount}
                  </motion.strong>
                </AnimatePresence>
              </span>
            </>
          ) : (
            <span>Live · Protected</span>
          )}
        </span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: EASE_SMOOTH }}
            className="pointer-events-none absolute right-0 top-full z-40 mt-2 whitespace-nowrap rounded-lg border border-white/15 bg-[#0E0F21] px-3 py-1.5 text-xs font-medium text-slate-200 shadow-xl"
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
 * Cosmic Dark shared button primitive.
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
      "cosmic-gradient-btn border border-white/15 font-semibold",
    emerald:
      "bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 font-semibold",
    accent:
      "cosmic-gradient-btn border border-white/15 font-semibold",
    slate:
      "bg-white/10 hover:bg-white/15 text-white border border-white/15 font-semibold",
    secondary:
      "bg-[#14152B] text-slate-200 border border-white/12 hover:border-purple-400/45 hover:bg-[#1B1C38] hover:text-white font-semibold",
    cyan:
      "bg-violet-500/15 text-violet-200 border border-violet-500/35 hover:bg-violet-500/25 font-semibold",
    danger:
      "bg-rose-500/80 text-white border border-rose-400/50 hover:bg-rose-500 font-semibold",
    dangerOutline:
      "bg-rose-500/15 text-rose-300 border border-rose-500/35 hover:bg-rose-500/25 font-semibold",
  };

  return (
    <button
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold tracking-normal transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/60 focus-visible:ring-offset-1 focus-visible:ring-offset-[#060611] disabled:cursor-not-allowed disabled:opacity-50 ${
        variants[variant] || variants.primary
      } ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

/**
 * Calm dark skeleton placeholder.
 */
export function SkeletonBlock({ className = "h-4 w-full" }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-md bg-white/[0.08] ${className}`}
    />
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
 * Dark-mode safe semantic status badge.
 */
export function StatusBadge({ status, icon: Icon }) {
  const s = (status || "").toUpperCase();
  const formatStatusLabel = (raw) => {
    const str = String(raw || "").replace(/_/g, " ").toLowerCase();
    return str.replace(/\b\w/g, (ch) => ch.toUpperCase());
  };
  const labels = {
    PROPOSED_RESOLUTION: "AI Proposed Resolution",
    AUTO_RESOLVED: "AI Proposed Resolution",
    HUMAN_REVIEW: "Human Review",
    DISPUTED_REOPENED: "Disputed Reopened",
    VERIFIED_RESOLVED: "Verified Resolved",
    IN_PROGRESS: "In Progress",
    SENSITIVE: "Sensitive",
    "IDENTITY HIDDEN": "Identity Hidden",
  };
  const titles = {
    PROPOSED_RESOLUTION: "AI Proposed Resolution — Awaiting Verification",
    AUTO_RESOLVED: "AI Proposed Resolution — Awaiting Verification",
  };
  const styles = {
    PROPOSED_RESOLUTION: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    AUTO_RESOLVED: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    RESOLVED: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    VERIFIED_RESOLVED: "bg-emerald-500/20 text-emerald-200 border-emerald-400/40",
    DISPATCHED: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    HUMAN_REVIEW: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    DISPUTED_REOPENED: "bg-rose-500/15 text-rose-300 border-rose-500/30",
    SENSITIVE: "bg-violet-500/15 text-violet-300 border-violet-500/35",
    "IDENTITY HIDDEN": "bg-rose-500/15 text-rose-300 border-rose-500/30",
    IN_PROGRESS: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    QUEUED: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    RECEIVED: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    PROCESSING: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    OPEN: "bg-white/[0.08] text-slate-200 border-white/15",
  };
  const dotColors = {
    PROPOSED_RESOLUTION: "bg-violet-400",
    AUTO_RESOLVED: "bg-violet-400",
    RESOLVED: "bg-emerald-400",
    VERIFIED_RESOLVED: "bg-emerald-300",
    DISPATCHED: "bg-emerald-400",
    HUMAN_REVIEW: "bg-amber-400",
    DISPUTED_REOPENED: "bg-rose-400",
    SENSITIVE: "bg-violet-400",
    "IDENTITY HIDDEN": "bg-rose-400",
    IN_PROGRESS: "bg-amber-400",
    QUEUED: "bg-violet-400",
    RECEIVED: "bg-violet-400",
    PROCESSING: "bg-violet-400",
    OPEN: "bg-slate-400",
  };

  return (
    <span
      title={titles[s] || undefined}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold tracking-normal tabular-nums ${
        styles[s] || "border-white/15 bg-white/[0.06] text-slate-200"
      }`}
    >
      {Icon ? (
        <Icon className="h-3 w-3 shrink-0" />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${dotColors[s] || "bg-slate-400"}`} />
      )}
      {labels[s] || formatStatusLabel(status)}
    </span>
  );
}

/**
 * Cosmic Dark Page Header Banner.
 */
export function PageHeaderBanner({
  icon: Icon,
  titleLead,
  titleAccent,
  rightSlot,
}) {
  return (
    <div className="relative flex flex-col gap-3 overflow-hidden rounded-2xl border border-white/10 bg-[#0E0F21]/90 px-5 py-4 backdrop-blur-md sm:flex-row sm:items-center sm:justify-between">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-1"
        style={{
          background: "linear-gradient(180deg, #A855F7 0%, #EC4899 52%, #FDBA74 100%)",
        }}
      />
      <div className="flex items-center gap-3 pl-2">
        {Icon && (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.08] text-white">
            <Icon className="h-5 w-5" />
          </div>
        )}
        <h2 className="font-display text-2xl font-extrabold leading-tight tracking-[-0.02em] text-white">
          {titleLead}{" "}
          {titleAccent && (
            <span className="cosmic-gradient-text">{titleAccent}</span>
          )}
        </h2>
      </div>
      {rightSlot && <div className="flex flex-wrap items-center gap-2.5">{rightSlot}</div>}
    </div>
  );
}
