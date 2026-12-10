import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

/**
 * Vengeance UI Spotlight Navbar (Obsidian Dark Edition) with Framer Motion layoutId pill.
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
      className="relative flex flex-wrap items-center gap-1 rounded-full border border-white/10 bg-[#11141C] p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
    >
      {hoverPos.active && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full transition-opacity duration-200"
          style={{
            background: `radial-gradient(140px circle at ${hoverPos.x}px ${hoverPos.y}px, rgba(56,189,248,0.12), transparent 70%)`,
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
                ? "text-[#F4F4F5]"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="nav-spotlight-pill"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute inset-0 -z-10 rounded-full border border-white/15 bg-[#1C2230] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
              />
            )}
            <Icon
              className={`h-3.5 w-3.5 shrink-0 ${
                isActive ? "text-emerald-400" : "text-zinc-400"
              }`}
            />
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null && (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                  isActive
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                    : "bg-white/[0.06] text-zinc-300"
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
 * Skiper UI Dynamic Island status pill showing live Gemini / pgvector / Review telemetry.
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
      transition={{ type: "spring", stiffness: 380, damping: 28 }}
      className="group relative flex items-center gap-2.5 overflow-hidden rounded-full border border-white/12 bg-[#11141C] px-3.5 py-1.5 text-[11px] font-medium text-[#F4F4F5] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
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

      <span className="font-mono tracking-normal tabular-nums text-zinc-100">
        {isHealthy ? modelLabel : "Syncing..."}
      </span>

      <span className="h-3 w-px bg-white/10" />

      <span className="font-mono text-sky-300 tabular-nums">{dbLabel}</span>

      <span className="h-3 w-px bg-white/10" />

      <span className="font-mono text-zinc-300 tabular-nums">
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
            transition={{ duration: 0.18 }}
            className="hidden items-center gap-2 overflow-hidden whitespace-nowrap font-mono text-[10px] text-zinc-400 sm:inline-flex"
          >
            <span className="h-3 w-px bg-white/10" />
            <span>{health?.langfuse_enabled ? "Langfuse Live" : "Local Trace"}</span>
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

/**
 * Vengeance UI displacement button with Obsidian glass / Emerald / Crimson variants.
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
      "bg-emerald-500 text-[#05100B] border border-emerald-400/60 hover:bg-emerald-400 font-semibold shadow-[0_0_20px_rgba(16,185,129,0.22),inset_0_1px_0_rgba(255,255,255,0.35)]",
    secondary:
      "bg-[#171B26] text-zinc-200 border border-white/12 hover:border-white/25 hover:bg-[#1E2433] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]",
    emerald:
      "bg-emerald-500 text-[#05100B] border border-emerald-400/60 hover:bg-emerald-400 font-semibold shadow-[0_0_18px_rgba(16,185,129,0.2)]",
    cyan:
      "bg-sky-500/15 text-sky-300 border border-sky-400/35 hover:bg-sky-500/25 hover:border-sky-400/60",
    danger:
      "bg-rose-500 text-white border border-rose-400/60 hover:bg-rose-400 font-semibold shadow-[0_0_16px_rgba(244,63,94,0.2)]",
    dangerOutline:
      "bg-rose-500/10 text-rose-300 border border-rose-500/35 hover:bg-rose-500/20 hover:border-rose-400/60",
  };

  return (
    <motion.button
      whileHover={disabled ? undefined : { y: -1 }}
      whileTap={disabled ? undefined : { scale: 0.985, y: 0 }}
      transition={{ duration: 0.14, ease: "easeOut" }}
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
            animate={{ scaleY: [0.45, 1, 0.45], opacity: [0.5, 1, 0.5] }}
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
 * Vengeance UI animated tooltip in dark obsidian glass.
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
            transition={{ duration: 0.15 }}
            className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-2 w-60 -translate-x-1/2 rounded-lg border border-white/15 bg-[#171B26] px-3 py-2 text-[11px] font-normal leading-snug text-zinc-200 shadow-2xl"
          >
            {content}
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  );
}

/**
 * High-contrast dark-mode semantic status pill.
 */
export function StatusBadge({ status, icon: Icon }) {
  const s = (status || "").toUpperCase();
  const styles = {
    AUTO_RESOLVED: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
    RESOLVED: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
    DISPATCHED: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
    HUMAN_REVIEW: "border-amber-500/35 bg-amber-500/15 text-amber-300",
    DISPUTED_REOPENED: "border-rose-500/35 bg-rose-500/15 text-rose-300",
    SENSITIVE: "border-rose-500/35 bg-rose-500/15 text-rose-300",
    "IDENTITY HIDDEN": "border-sky-500/35 bg-sky-500/15 text-sky-300",
    IN_PROGRESS: "border-sky-500/35 bg-sky-500/15 text-sky-300",
    OPEN: "border-white/15 bg-white/[0.06] text-zinc-200",
  };
  const dotColors = {
    AUTO_RESOLVED: "bg-emerald-400",
    RESOLVED: "bg-emerald-400",
    DISPATCHED: "bg-emerald-400",
    HUMAN_REVIEW: "bg-amber-400",
    DISPUTED_REOPENED: "bg-rose-400",
    SENSITIVE: "bg-rose-400",
    "IDENTITY HIDDEN": "bg-sky-400",
    IN_PROGRESS: "bg-sky-400",
    OPEN: "bg-zinc-400",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider tabular-nums ${
        styles[s] || "border-white/15 bg-white/[0.05] text-zinc-300"
      }`}
    >
      {Icon ? (
        <Icon className="h-3 w-3 shrink-0" />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${dotColors[s] || "bg-zinc-400"}`} />
      )}
      {status}
    </span>
  );
}
