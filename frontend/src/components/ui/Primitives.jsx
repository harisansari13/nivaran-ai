import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

/**
 * Vengeance UI-inspired Spotlight Navbar with Framer Motion layoutId pill transitions.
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
      className="relative flex flex-wrap items-center gap-1 rounded-full border border-zinc-200/90 bg-[#F3F2EE]/90 p-1 shadow-[0_1px_2px_rgba(17,19,21,0.04)]"
    >
      {hoverPos.active && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full transition-opacity duration-200"
          style={{
            background: `radial-gradient(120px circle at ${hoverPos.x}px ${hoverPos.y}px, rgba(17,19,21,0.06), transparent 70%)`,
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
                ? "text-[#FAF9F6]"
                : "text-zinc-600 hover:text-[#111315]"
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="nav-spotlight-pill"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute inset-0 -z-10 rounded-full bg-[#111315] shadow-sm"
              />
            )}
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null && (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                  isActive
                    ? "bg-white/15 text-[#FAF9F6]"
                    : "bg-zinc-200/80 text-[#111315]"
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
 * Skiper UI-style Dynamic Island live system health & queue status pill.
 */
export function DynamicIslandStatus({ health, activeReviewCount }) {
  const [expanded, setExpanded] = useState(false);
  const isHealthy = health?.status === "healthy";
  const dbLabel =
    health?.database_backend === "supabase_pgvector"
      ? "Supabase pgvector"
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
      className="group relative flex items-center gap-2.5 overflow-hidden rounded-full border border-zinc-800 bg-[#111315] px-3.5 py-1.5 text-[11px] font-medium text-[#FAF9F6] shadow-sm"
      title="Live Pipeline Telemetry"
    >
      <span className="relative flex h-2 w-2 shrink-0">
        {isHealthy && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
        )}
        <span
          className={`relative inline-flex h-2 w-2 rounded-full ${
            isHealthy ? "bg-emerald-400" : "bg-amber-400"
          }`}
        />
      </span>

      <span className="font-mono tracking-normal tabular-nums">
        {isHealthy ? modelLabel : "Syncing..."}
      </span>

      <span className="h-3 w-px bg-white/15" />

      <span className="font-mono text-zinc-300 tabular-nums">
        Review:{" "}
        <strong className="font-bold text-white">{activeReviewCount}</strong>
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
            <span className="h-3 w-px bg-white/15" />
            <span>{dbLabel}</span>
            <span>·</span>
            <span>{health?.langfuse_enabled ? "Langfuse Live" : "Local Trace"}</span>
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

/**
 * Vengeance UI displacement hover button with 60fps transform micro-physics.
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
      "bg-[#111315] text-[#FAF9F6] border border-[#111315] hover:bg-[#23272B] shadow-[0_1px_2px_rgba(17,19,21,0.12)]",
    secondary:
      "bg-white text-[#111315] border border-zinc-300 hover:border-zinc-900 hover:bg-[#F3F2EE]",
    emerald:
      "bg-emerald-700 text-white border border-emerald-700 hover:bg-emerald-800 shadow-sm",
    danger:
      "bg-rose-700 text-white border border-rose-700 hover:bg-rose-800 shadow-sm",
    dangerOutline:
      "bg-rose-50/80 text-rose-800 border border-rose-300 hover:bg-rose-100",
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
 * Vengeance UI kinetic bar loader for multi-agent execution states.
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
 * Vengeance UI animated tooltip for deterministic rules & SLA disclaimers.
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
            className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-2 w-60 -translate-x-1/2 rounded-lg border border-zinc-800 bg-[#111315] px-2.5 py-2 text-[11px] font-normal leading-snug text-[#FAF9F6] shadow-lg"
          >
            {content}
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  );
}

/**
 * High-contrast editorial status pill with semantic dot.
 */
export function StatusBadge({ status, icon: Icon }) {
  const s = (status || "").toUpperCase();
  const styles = {
    AUTO_RESOLVED: "border-emerald-300 bg-emerald-50 text-emerald-900",
    RESOLVED: "border-emerald-300 bg-emerald-50 text-emerald-900",
    HUMAN_REVIEW: "border-amber-300 bg-amber-50 text-amber-950",
    DISPUTED_REOPENED: "border-rose-300 bg-rose-50 text-rose-900",
    SENSITIVE: "border-rose-300 bg-rose-50 text-rose-900",
    "IDENTITY HIDDEN": "border-[#111315] bg-[#111315] text-[#FAF9F6]",
    IN_PROGRESS: "border-zinc-300 bg-zinc-100 text-[#111315]",
    OPEN: "border-zinc-300 bg-white text-zinc-800",
  };
  const dotColors = {
    AUTO_RESOLVED: "bg-emerald-600",
    RESOLVED: "bg-emerald-600",
    HUMAN_REVIEW: "bg-amber-600",
    DISPUTED_REOPENED: "bg-rose-600",
    SENSITIVE: "bg-rose-600",
    "IDENTITY HIDDEN": "bg-emerald-400",
    IN_PROGRESS: "bg-zinc-700",
    OPEN: "bg-zinc-500",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider tabular-nums ${
        styles[s] || "border-zinc-200 bg-[#F3F2EE] text-zinc-800"
      }`}
    >
      {Icon ? (
        <Icon className="h-3 w-3 shrink-0" />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${dotColors[s] || "bg-zinc-500"}`} />
      )}
      {status}
    </span>
  );
}
