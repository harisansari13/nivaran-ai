import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { EASE_SMOOTH, SPRING_SNAPPY } from "../../lib/motion";

export const CIVIC_EASE = EASE_SMOOTH;

/**
 * Clean pill navbar using Deep Slate Navy (#36415A) active pill and animated icon hooks.
 */
export function SpotlightNavbar({ tabs, activeTab, onSelect }) {
  return (
    <nav
      aria-label="Primary Workspace Navigation"
      className="relative flex flex-wrap items-center gap-1 rounded-full border border-[#36415A]/20 bg-[#F7FAFB] p-1"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        const iconClass = `shrink-0 ${
          isActive ? "text-white" : "text-[#36415A]/80"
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
                : "text-[#36415A] hover:text-[#36415A]"
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="nav-active-pill"
                transition={SPRING_SNAPPY}
                className="absolute inset-0 -z-10 rounded-full bg-[#36415A] shadow-sm"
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
                className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                  isActive
                    ? "border-white/25 bg-white/20 text-white"
                    : "border-[#36415A]/20 bg-white text-[#36415A]"
                }`}
              >
                {tab.badge}
              </span>
            ) : tab.badgeDot ? (
              <span
                title={tab.badgeTitle || "Sign in to view pending reviews"}
                aria-label={tab.badgeTitle || "Officer sign-in required"}
                className={`h-2 w-2 rounded-full ${
                  isActive ? "bg-[#9ED3DC]" : "bg-[#9ED3DC] ring-1 ring-[#36415A]/30"
                }`}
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
        className="inline-flex items-center gap-2 rounded-full border border-[#9ED3DC] bg-[#9ED3DC]/35 px-3.5 py-1.5 text-xs font-semibold text-[#36415A] shadow-2xs transition-colors duration-150 hover:bg-[#9ED3DC]/55"
        title={`${modelLabel} · ${dbLabel}`}
      >
        <span className="relative flex h-2 w-2 shrink-0">
          {isHealthy && (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#2A835F] opacity-75" />
          )}
          <span
            className={`relative inline-flex h-2 w-2 rounded-full ${
              isHealthy ? "bg-[#2A835F]" : "bg-[#B45309]"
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
                    transition={{ duration: 0.18, ease: EASE_SMOOTH }}
                    className="font-mono font-bold tabular-nums"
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
            className="pointer-events-none absolute right-0 top-full z-40 mt-2 whitespace-nowrap rounded-lg border border-[#36415A]/20 bg-white px-3 py-1.5 text-[11px] font-medium text-[#36415A] shadow-md"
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
 * Civic Royal Blue primary CTAs + Velour/Semantic Emerald resolve + Slate/White secondary controls.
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
      "btn-sheen bg-[#36415A] hover:bg-[#2A3348] text-white border border-[#36415A] shadow-[0_3px_12px_rgba(54,65,90,0.22)] font-semibold",
    emerald:
      "btn-sheen bg-[#2A835F] hover:bg-[#216B4D] text-white border border-[#2A835F] shadow-[0_3px_12px_rgba(42,131,95,0.22)] font-semibold",
    slate:
      "bg-[#36415A] hover:bg-[#2A3348] text-white border border-[#36415A] shadow-sm font-semibold",
    secondary:
      "bg-white text-[#36415A] border border-[#36415A]/20 hover:border-[#9ED3DC] hover:bg-[#9ED3DC]/20 font-semibold",
    cyan:
      "bg-[#9ED3DC]/30 text-[#36415A] border border-[#9ED3DC] hover:bg-[#9ED3DC]/50 font-semibold",
    danger:
      "bg-[#BE123C] text-white border border-[#BE123C] hover:bg-rose-800 shadow-sm font-semibold",
    dangerOutline:
      "bg-rose-50 text-[#BE123C] border border-rose-300 hover:bg-rose-100 hover:border-rose-400 font-semibold",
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
 * High-contrast Semantic Status Badge (#15803D resolved, #B45309 SLA warning, #BE123C sensitive).
 */
export function StatusBadge({ status, icon: Icon }) {
  const s = (status || "").toUpperCase();
  const labels = {
    PROPOSED_RESOLUTION: "AI Proposed Resolution",
    AUTO_RESOLVED: "AI Proposed Resolution",
  };
  const titles = {
    PROPOSED_RESOLUTION: "AI Proposed Resolution — Awaiting Verification",
    AUTO_RESOLVED: "AI Proposed Resolution — Awaiting Verification",
  };
  const styles = {
    PROPOSED_RESOLUTION: "bg-[#9ED3DC]/35 text-[#36415A] border-[#78BAC6]",
    AUTO_RESOLVED: "bg-[#9ED3DC]/35 text-[#36415A] border-[#78BAC6]",
    RESOLVED: "bg-[#2A835F]/10 text-[#2A835F] border-[#2A835F]/35",
    VERIFIED_RESOLVED: "bg-[#2A835F] text-white border-[#2A835F]",
    DISPATCHED: "bg-[#2A835F]/10 text-[#2A835F] border-[#2A835F]/35",
    HUMAN_REVIEW: "bg-amber-50 text-[#B45309] border-amber-300",
    DISPUTED_REOPENED: "bg-rose-50 text-[#BE123C] border-rose-300",
    SENSITIVE: "bg-rose-50 text-[#BE123C] border-rose-300",
    "IDENTITY HIDDEN": "bg-rose-50 text-[#BE123C] border-rose-300",
    IN_PROGRESS: "bg-[#9ED3DC]/35 text-[#36415A] border-[#78BAC6]",
    QUEUED: "bg-[#9ED3DC]/35 text-[#36415A] border-[#78BAC6]",
    RECEIVED: "bg-[#9ED3DC]/35 text-[#36415A] border-[#78BAC6]",
    PROCESSING: "bg-[#9ED3DC]/35 text-[#36415A] border-[#78BAC6]",
    OPEN: "bg-[#36415A]/8 text-[#36415A] border-[#36415A]/20",
  };
  const dotColors = {
    PROPOSED_RESOLUTION: "bg-[#2A835F]",
    AUTO_RESOLVED: "bg-[#2A835F]",
    RESOLVED: "bg-[#2A835F]",
    VERIFIED_RESOLVED: "bg-white",
    DISPATCHED: "bg-[#2A835F]",
    HUMAN_REVIEW: "bg-[#B45309]",
    DISPUTED_REOPENED: "bg-[#BE123C]",
    SENSITIVE: "bg-[#BE123C]",
    "IDENTITY HIDDEN": "bg-[#BE123C]",
    IN_PROGRESS: "bg-[#36415A]",
    QUEUED: "bg-[#36415A]",
    RECEIVED: "bg-[#36415A]",
    PROCESSING: "bg-[#36415A]",
    OPEN: "bg-[#36415A]/60",
  };

  return (
    <span
      title={titles[s] || undefined}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide tabular-nums ${
        styles[s] || "border-[#36415A]/20 bg-[#F7FAFB] text-[#36415A]"
      }`}
    >
      {Icon ? (
        <Icon className="h-3 w-3 shrink-0" />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${dotColors[s] || "bg-[#36415A]/60"}`} />
      )}
      {labels[s] || status}
    </span>
  );
}

/**
 * Clean Page Header Banner used on Officer Panel and Map & Logs views.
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
      className="relative overflow-hidden rounded-2xl border border-[#36415A]/20 bg-gradient-to-r from-white via-[#F9FCFD] to-[#9ED3DC]/30 px-6 py-5 shadow-[0_1px_2px_rgba(54,65,90,0.04),0_12px_28px_-14px_rgba(54,65,90,0.12)]"
    >
      <div
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-1.5 bg-[#36415A]"
      />
      <div className="relative flex flex-col gap-4 pl-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-4 sm:items-center">
          {Icon && (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#36415A] text-white shadow-sm">
              <Icon className="h-5 w-5" />
            </div>
          )}
          <div>
            <h2 className="font-display text-2xl font-bold leading-tight tracking-[-0.02em] text-[#36415A] sm:text-[28px]">
              {titleLead}{" "}
              <span className="text-[#2A835F]">{titleAccent}</span>
            </h2>
            {subtitle && (
              <p className="mt-1 text-sm font-medium text-[#36415A]/75">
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
