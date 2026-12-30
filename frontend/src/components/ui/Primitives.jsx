import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { EASE_SMOOTH, SPRING_SNAPPY } from "../../lib/motion";

export const CIVIC_EASE = EASE_SMOOTH;

/**
 * Clean pill navbar using Deep Slate Navy (#0F2942) active pill and animated icon hooks.
 */
export function SpotlightNavbar({ tabs, activeTab, onSelect }) {
  return (
    <nav
      aria-label="Primary Workspace Navigation"
      className="relative flex flex-wrap items-center gap-1 rounded-full border border-[#0F2942]/20 bg-[#F1F5F9] p-1"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        const iconClass = `shrink-0 ${
          isActive ? "text-white" : "text-[#0F2942]/80"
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
                : "text-[#0F2942] hover:text-[#0F2942]"
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="nav-active-pill"
                transition={SPRING_SNAPPY}
                className="absolute inset-0 -z-10 rounded-full bg-[#0F2942] shadow-sm"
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
                    : "border-[#0F2942]/20 bg-white text-[#0F2942]"
                }`}
              >
                {tab.badge}
              </span>
            ) : tab.badgeDot ? (
              <span
                title={tab.badgeTitle || "Sign in to view pending reviews"}
                aria-label={tab.badgeTitle || "Officer sign-in required"}
                className={`h-2 w-2 rounded-full ${
                  isActive ? "bg-[#DCEBF3]" : "bg-[#DCEBF3] ring-1 ring-[#0F2942]/30"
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
        className="inline-flex items-center gap-2 rounded-full border border-[#DCEBF3] bg-[#DCEBF3]/35 px-3.5 py-1.5 text-xs font-semibold text-[#0F2942] shadow-2xs transition-colors duration-150 hover:bg-[#DCEBF3]/55"
        title={`${modelLabel} · ${dbLabel}`}
      >
        <span className="relative flex h-2 w-2 shrink-0">
          {isHealthy && (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0D7A5F] opacity-75" />
          )}
          <span
            className={`relative inline-flex h-2 w-2 rounded-full ${
              isHealthy ? "bg-[#0D7A5F]" : "bg-[#B45309]"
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
            className="pointer-events-none absolute right-0 top-full z-40 mt-2 whitespace-nowrap rounded-lg border border-[#0F2942]/20 bg-white px-3 py-1.5 text-[11px] font-medium text-[#0F2942] shadow-md"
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
  const variants = {
    primary:
      "bg-[#102B43] hover:bg-[#163A59] text-white border border-[#102B43] font-semibold",
    emerald:
      "bg-[#0A6651] hover:bg-[#084F3F] text-white border border-[#0A6651] font-semibold",
    accent:
      "bg-[#0A6651] hover:bg-[#084F3F] text-white border border-[#0A6651] font-semibold",
    slate:
      "bg-[#102B43] hover:bg-[#163A59] text-white border border-[#102B43] font-semibold",
    secondary:
      "bg-white text-[#102B43] border border-[#CBD5E1] hover:border-[#102B43]/50 hover:bg-[#F5F8FA] font-semibold",
    cyan:
      "bg-[#F5F8FA] text-[#102B43] border border-[#CBD5E1] hover:bg-[#E2E8EE]/60 font-semibold",
    danger:
      "bg-[#BE123C] text-white border border-[#BE123C] hover:bg-rose-800 font-semibold",
    dangerOutline:
      "bg-rose-50 text-[#BE123C] border border-rose-300 hover:bg-rose-100 hover:border-rose-400 font-semibold",
  };

  return (
    <button
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold tracking-normal transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A6651]/45 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 ${
        variants[variant] || variants.primary
      } ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

/**
 * Calm neutral skeleton placeholder to prevent layout shift while data loads.
 */
export function SkeletonBlock({ className = "h-4 w-full" }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-md bg-[#E2E8EE]/70 ${className}`}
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
 * High-contrast Semantic Status Badge (#15803D resolved, #B45309 SLA warning, #BE123C sensitive).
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
    PROPOSED_RESOLUTION: "bg-[#DCEBF3]/35 text-[#0F2942] border-[#94BCCF]",
    AUTO_RESOLVED: "bg-[#DCEBF3]/35 text-[#0F2942] border-[#94BCCF]",
    RESOLVED: "bg-[#0D7A5F]/10 text-[#0D7A5F] border-[#0D7A5F]/35",
    VERIFIED_RESOLVED: "bg-[#0D7A5F] text-white border-[#0D7A5F]",
    DISPATCHED: "bg-[#0D7A5F]/10 text-[#0D7A5F] border-[#0D7A5F]/35",
    HUMAN_REVIEW: "bg-amber-50 text-[#B45309] border-amber-300",
    DISPUTED_REOPENED: "bg-rose-50 text-[#BE123C] border-rose-300",
    SENSITIVE: "bg-rose-50 text-[#BE123C] border-rose-300",
    "IDENTITY HIDDEN": "bg-rose-50 text-[#BE123C] border-rose-300",
    IN_PROGRESS: "bg-[#DCEBF3]/35 text-[#0F2942] border-[#94BCCF]",
    QUEUED: "bg-[#DCEBF3]/35 text-[#0F2942] border-[#94BCCF]",
    RECEIVED: "bg-[#DCEBF3]/35 text-[#0F2942] border-[#94BCCF]",
    PROCESSING: "bg-[#DCEBF3]/35 text-[#0F2942] border-[#94BCCF]",
    OPEN: "bg-[#0F2942]/8 text-[#0F2942] border-[#0F2942]/20",
  };
  const dotColors = {
    PROPOSED_RESOLUTION: "bg-[#0D7A5F]",
    AUTO_RESOLVED: "bg-[#0D7A5F]",
    RESOLVED: "bg-[#0D7A5F]",
    VERIFIED_RESOLVED: "bg-white",
    DISPATCHED: "bg-[#0D7A5F]",
    HUMAN_REVIEW: "bg-[#B45309]",
    DISPUTED_REOPENED: "bg-[#BE123C]",
    SENSITIVE: "bg-[#BE123C]",
    "IDENTITY HIDDEN": "bg-[#BE123C]",
    IN_PROGRESS: "bg-[#0F2942]",
    QUEUED: "bg-[#0F2942]",
    RECEIVED: "bg-[#0F2942]",
    PROCESSING: "bg-[#0F2942]",
    OPEN: "bg-[#0F2942]/60",
  };

  return (
    <span
      title={titles[s] || undefined}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold tracking-normal tabular-nums ${
        styles[s] || "border-[#0F2942]/20 bg-[#F1F5F9] text-[#0F2942]"
      }`}
    >
      {Icon ? (
        <Icon className="h-3 w-3 shrink-0" />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${dotColors[s] || "bg-[#0F2942]/60"}`} />
      )}
      {labels[s] || formatStatusLabel(status)}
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
      transition={{ duration: 0.2, ease: EASE_SMOOTH }}
      className="relative overflow-hidden rounded-2xl border border-[#E2E8EE] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(16,43,67,0.04)] sm:px-6 sm:py-5"
    >
      <div
        aria-hidden="true"
        className="absolute inset-y-3 left-0 w-1 rounded-r-full bg-[#10866B]"
      />
      <div className="relative flex flex-col gap-4 pl-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-4 sm:items-center">
          {Icon && (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0F2942] text-white shadow-sm">
              <Icon className="h-5 w-5" />
            </div>
          )}
          <div>
            <h2 className="font-display text-2xl font-bold leading-tight tracking-[-0.02em] text-[#0F2942] sm:text-[28px]">
              {titleLead}{" "}
              <span className="text-[#0D7A5F]">{titleAccent}</span>
            </h2>
            {subtitle && (
              <p className="mt-1 text-sm font-medium text-[#0F2942]/75">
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
