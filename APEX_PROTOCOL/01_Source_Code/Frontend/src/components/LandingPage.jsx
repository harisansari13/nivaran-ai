import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Command,
  Database,
  Eye,
  FileSearch,
  GitBranch,
  Globe2,
  History,
  Lock,
  MapPin,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  WifiOff,
  Zap,
} from "lucide-react";
import CosmicGlobe from "./CosmicGlobe";
import { EASE_SMOOTH } from "../lib/motion";

const STREAM_STEPS = [
  { id: "intake", name: "intake_node", status: "Done", tone: "emerald", detail: "MR/HI/EN parsed · Vazirabad" },
  { id: "rag", name: "rag_cluster_node", status: "Done", tone: "emerald", detail: "3 similar cases matched" },
  { id: "policy", name: "policy_gate_node", status: "Human Review", tone: "amber", detail: "Safety guardrail verified" },
  { id: "sla", name: "sla_predictor_node", status: "High Risk", tone: "rose", detail: "48h demo SLA alert armed" },
  { id: "action", name: "action_node", status: "WO Dispatched", tone: "violet", detail: "SHA-256 ledger appended" },
];

const FEATURE_GRID = [
  {
    icon: WifiOff,
    title: "Zero-Login & Offline Safe",
    desc: "Auto-saved drafts and IndexedDB retry queue with single-ticket idempotency (Ext 05).",
  },
  {
    icon: Lock,
    title: "Prompt Guard & DPDP Privacy",
    desc: "Neutralizes prompt injection and redacts phones, IDs, and localities on sensitive cases (Ext 02).",
  },
  {
    icon: GitBranch,
    title: "Multi-Dept Dependency DAG",
    desc: "Splits cross-department repairs into linked tasks with hand-off loop detection (Ext 03).",
  },
  {
    icon: Camera,
    title: "Field Photo Anti-Spoofing",
    desc: "Before/after comparison with hash reuse detection and fair uncertainty flags (Ext 04).",
  },
  {
    icon: TrendingUp,
    title: "Recurring Hotspot Analysis",
    desc: "Separates one-day bursts from chronic post-repair infrastructure faults (Ext 06).",
  },
  {
    icon: ShieldCheck,
    title: "SLA Ladder, Reopen & Live Policy",
    desc: "Automated escalation, citizen dispute rights, and zero-restart schema updates (Ext 01 & 07).",
  },
];

const QUICK_ACTIONS = [
  { id: "track", label: "Track GRV Ticket", icon: FileSearch, color: "text-emerald-300" },
  { id: "file", label: "File New Complaint", icon: Send, color: "text-pink-300" },
  { id: "officer", label: "Open Officer Panel", icon: Eye, color: "text-violet-300" },
  { id: "audit", label: "Inspect Audit Ledger", icon: History, color: "text-orange-200" },
];

function handleSpotlightMove(e) {
  const rect = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--mouse-x", `${e.clientX - rect.left}px`);
  e.currentTarget.style.setProperty("--mouse-y", `${e.clientY - rect.top}px`);
}

function getToneClasses(tone) {
  if (tone === "emerald") return "border-emerald-500/35 bg-emerald-500/15 text-emerald-300";
  if (tone === "amber") return "border-amber-500/35 bg-amber-500/15 text-amber-300";
  if (tone === "rose") return "border-rose-500/35 bg-rose-500/15 text-rose-300";
  return "border-violet-500/35 bg-violet-500/15 text-violet-300";
}

export default function LandingPage({
  authUser,
  onStartComplaint,
  onTrackTicket,
  onOpenOfficer,
}) {
  const isSignedIn = Boolean(authUser);
  const [quickTrackId, setQuickTrackId] = useState("");
  const [cmdQuery, setCmdQuery] = useState("");

  // 1. Hero Live Pipeline stage cycle (0 -> 1 -> 2 every ~2.4s)
  const [pipelineStage, setPipelineStage] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => {
      setPipelineStage((s) => (s + 1) % 3);
    }, 2400);
    return () => window.clearInterval(id);
  }, []);

  // 2. Left Bento Card auto-streaming agent feed (loops ~8s, pauses on hover)
  const [streamStep, setStreamStep] = useState(1);
  const [streamPaused, setStreamPaused] = useState(false);
  useEffect(() => {
    if (streamPaused) return;
    const id = window.setInterval(() => {
      setStreamStep((prev) => (prev >= STREAM_STEPS.length + 1 ? 1 : prev + 1));
    }, 1350);
    return () => window.clearInterval(id);
  }, [streamPaused]);

  // 3. CMD + K Quick Actions gliding highlight bar
  const [activeCmdIdx, setActiveCmdIdx] = useState(0);
  const [cmdHovering, setCmdHovering] = useState(false);
  useEffect(() => {
    if (cmdHovering) return;
    const id = window.setInterval(() => {
      setActiveCmdIdx((i) => (i + 1) % QUICK_ACTIONS.length);
    }, 2200);
    return () => window.clearInterval(id);
  }, [cmdHovering]);

  const handleQuickTrack = (e) => {
    e.preventDefault();
    const clean = quickTrackId.trim().toUpperCase();
    if (!clean) return;
    onTrackTicket?.(clean);
  };

  const handleCmdSubmit = (e) => {
    e.preventDefault();
    const clean = cmdQuery.trim().toUpperCase();
    if (!clean) return;
    onTrackTicket?.(clean);
  };

  const handleQuickAction = (actionId) => {
    if (actionId === "file") onStartComplaint?.();
    else if (actionId === "officer" || actionId === "audit") onOpenOfficer?.();
    else if (actionId === "track") {
      const clean = cmdQuery.trim().toUpperCase();
      if (clean) onTrackTicket?.(clean);
      else onStartComplaint?.();
    }
  };

  const roadsUnblocking = pipelineStage >= 2;

  return (
    <div className="relative mx-auto max-w-6xl space-y-16 pb-10 pt-4">
      {/* Subtle Drifting Starfield Background Layer */}
      <div
        aria-hidden="true"
        className="cosmic-starfield pointer-events-none fixed inset-0 -z-10 opacity-70"
      />

      {/* ── HERO SECTION ── */}
      <section className="relative flex flex-col items-center text-center">
        <div
          aria-hidden="true"
          className="cosmic-horizon-glow pointer-events-none absolute -top-24 left-1/2 h-[380px] w-[760px] rounded-full opacity-25 blur-3xl"
          style={{
            background: "radial-gradient(circle, #A855F7 0%, #EC4899 45%, transparent 72%)",
          }}
        />

        {/* Rotating Border-Beam Pill Badge */}
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: EASE_SMOOTH }}
          className="cosmic-badge-beam rounded-full"
        >
          <div className="inline-flex items-center gap-2 rounded-full bg-[#0B0C1C] px-3.5 py-1 text-xs font-semibold text-slate-200">
            <Sparkles className="h-3.5 w-3.5 text-pink-400" />
            <span>Nanded District · AI Civic Redressal</span>
          </div>
        </motion.div>

        <motion.h2
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, delay: 0.04, ease: EASE_SMOOTH }}
          className="mt-6 max-w-3xl font-display text-4xl font-black leading-[1.08] tracking-tight text-white sm:text-6xl"
        >
          Public grievances, resolved
          <br />
          <span className="cosmic-gradient-text">with clarity &amp; speed.</span>
        </motion.h2>

        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.08, ease: EASE_SMOOTH }}
          className="mt-5 max-w-xl text-sm leading-relaxed text-slate-400 sm:text-base"
        >
          Marathi, Hindi, or English · Zero login · Direct department routing with SLA accountability.
        </motion.p>

        {/* Centered Inline Action Bar */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.12, ease: EASE_SMOOTH }}
          className="mt-8 flex w-full max-w-xl flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-center"
        >
          <form
            onSubmit={handleQuickTrack}
            className="flex h-11 flex-1 items-center rounded-xl border border-white/15 bg-[#0E0F21]/90 p-1 backdrop-blur-md focus-within:border-purple-400/60 focus-within:ring-2 focus-within:ring-purple-500/20"
          >
            <Search className="ml-2.5 h-4 w-4 shrink-0 text-slate-400" />
            <input
              type="text"
              aria-label="Track grievance reference ID"
              value={quickTrackId}
              onChange={(e) => setQuickTrackId(e.target.value)}
              placeholder="Track GRV-2026-..."
              className="w-full bg-transparent px-2.5 font-mono text-xs text-slate-100 placeholder:font-sans placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!quickTrackId.trim()}
              className="inline-flex h-8 shrink-0 items-center rounded-lg border border-white/10 bg-white/10 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Track
            </button>
          </form>

          <button
            type="button"
            onClick={onStartComplaint}
            className="cosmic-gradient-btn inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-6 text-sm font-semibold transition-all duration-150"
          >
            <Send className="h-4 w-4" />
            Instant Complaint
            <ArrowRight className="h-4 w-4" />
          </button>
        </motion.div>

        {/* Animated Floating Dark App Preview Card with Breathing Horizon Glow */}
        <div className="relative mt-12 w-full">
          <div
            aria-hidden="true"
            className="cosmic-horizon-glow pointer-events-none absolute -top-8 left-1/2 h-24 w-[82%] rounded-full blur-2xl"
            style={{
              background:
                "linear-gradient(90deg, rgba(168,85,247,0.45) 0%, rgba(236,72,153,0.45) 50%, rgba(253,186,116,0.35) 100%)",
            }}
          />

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.16, ease: EASE_SMOOTH }}
            className="relative w-full overflow-hidden rounded-2xl border border-white/12 bg-[#0B0C1C]/92 p-5 text-left shadow-[0_32px_80px_-24px_rgba(0,0,0,0.9)] backdrop-blur-xl sm:p-6"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
              style={{
                background:
                  "linear-gradient(90deg, transparent 4%, #A855F7 28%, #EC4899 54%, #FDBA74 78%, transparent 96%)",
              }}
            />

            {/* Header Row + Live Pipeline Sonar Dot */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                <span className="ml-2 font-mono text-xs text-slate-400">
                  nivaran.nanded.gov.in / workspace
                </span>
              </div>
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-0.5 text-xs font-semibold text-emerald-300">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                Live Pipeline
              </span>
            </div>

            {/* Traveling Horizontal Glowing Connector Beam */}
            <div
              aria-hidden="true"
              className="relative my-4 hidden h-[2px] w-full overflow-hidden rounded-full bg-white/[0.06] md:block"
            >
              <div
                className="cosmic-beam-pulse absolute inset-y-0 w-1/3 rounded-full"
                style={{
                  background: "linear-gradient(90deg, transparent, #A855F7, #EC4899, #FDBA74, transparent)",
                }}
              />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 md:mt-0 md:grid-cols-3">
              {/* Stage 1: Citizen Intake */}
              <div
                className={`rounded-xl border p-4 transition-all duration-500 ${
                  pipelineStage === 0
                    ? "-translate-y-1 border-purple-400/60 bg-[#141530] shadow-[0_0_26px_rgba(168,85,247,0.22)]"
                    : "border-white/[0.08] bg-[#0E0F21]"
                }`}
              >
                <span className="text-xs font-semibold text-violet-300">1. Citizen Intake</span>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  &ldquo;Burst water pipe near Wazirabad damaged the road and broke a streetlight.&rdquo;
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 text-xs text-slate-300">
                    MR / HI / EN
                  </span>
                  <span className="rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-300">
                    Offline Safe
                  </span>
                </div>
              </div>

              {/* Stage 2: AI Triage & DAG */}
              <div
                className={`rounded-xl border p-4 transition-all duration-500 ${
                  pipelineStage === 1
                    ? "-translate-y-1 border-pink-400/60 bg-[#171430] shadow-[0_0_26px_rgba(236,72,153,0.22)]"
                    : "border-white/[0.08] bg-[#0E0F21]"
                }`}
              >
                <span className="text-xs font-semibold text-pink-300">2. AI Triage &amp; DAG</span>
                <div className="mt-2 space-y-1.5 font-mono text-xs">
                  <div className="flex items-center justify-between text-slate-200">
                    <span>Water Supply</span>
                    <span className="text-emerald-300">READY</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-200">
                    <span>Electricity</span>
                    <span className="text-emerald-300">READY</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-200">
                    <span>Roads / PWD</span>
                    <span
                      className={`transition-colors duration-300 ${
                        roadsUnblocking ? "text-emerald-300" : "text-amber-300"
                      }`}
                    >
                      {roadsUnblocking ? "UNBLOCKING" : "BLOCKED"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Stage 3: Officer Verification */}
              <div
                className={`rounded-xl border p-4 transition-all duration-500 ${
                  pipelineStage === 2
                    ? "-translate-y-1 border-orange-300/60 bg-[#1A152C] shadow-[0_0_26px_rgba(253,186,116,0.2)]"
                    : "border-white/[0.08] bg-[#0E0F21]"
                }`}
              >
                <span className="text-xs font-semibold text-orange-200">3. Officer Verification</span>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  Human review required for sensitive cases, SHA-256 ledger logged, before/after photo checked.
                </p>
                <div className="mt-3 flex items-center gap-2 text-xs text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Citizen Confirm / Reopen</span>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* ── GLOWING BEAM + 2-COLUMN BENTO SHOWCASE ── */}
      <section className="space-y-8">
        <div className="flex flex-col items-center text-center">
          <motion.div
            aria-hidden="true"
            initial={{ scaleY: 0 }}
            whileInView={{ scaleY: 1 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: 0.55, ease: EASE_SMOOTH }}
            style={{
              transformOrigin: "top",
              background: "linear-gradient(180deg, transparent 0%, #A855F7 55%, #EC4899 100%)",
            }}
            className="h-16 w-px"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.85 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: 0.3, delay: 0.25, ease: EASE_SMOOTH }}
            className="cosmic-gradient-btn flex h-11 w-11 items-center justify-center rounded-xl"
          >
            <Zap className="h-5 w-5 text-white" />
          </motion.div>
          <motion.h3
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.35, delay: 0.1, ease: EASE_SMOOTH }}
            className="mt-4 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl"
          >
            Built for citizens.
            <br />
            <span className="cosmic-gradient-text">Engineered for accountability.</span>
          </motion.h3>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Left Bento: Live Auto-Streaming Agent Activity Feed */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.35, ease: EASE_SMOOTH }}
            onMouseMove={handleSpotlightMove}
            onMouseEnter={() => setStreamPaused(true)}
            onMouseLeave={() => setStreamPaused(false)}
            className="spotlight-card cosmic-dot-grid relative flex flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0E0F21]/92 p-6"
          >
            <div className="relative z-10 flex items-center justify-between gap-2">
              <div>
                <h4 className="font-display text-lg font-bold text-white">
                  Transparent Multi-Agent Routing
                </h4>
                <p className="mt-1 text-xs text-slate-400">
                  Live LangGraph trace stream · hover to pause
                </p>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold ${
                  streamPaused
                    ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
                    : "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {streamPaused ? "Paused" : "Streaming"}
              </span>
            </div>

            <div className="relative z-10 mt-5 space-y-2.5">
              {/* Incoming complaint bubble */}
              <div className="rounded-xl border border-purple-400/25 bg-[#13142C] px-3.5 py-2.5 text-xs text-slate-200">
                <span className="font-mono text-violet-300">GRV-2026-DEMO</span>
                <span className="mx-2 text-slate-500">·</span>
                &ldquo;पाणी पुरवठा तीन दिवसांपासून बंद आहे, वजिराबाद.&rdquo;
              </div>

              {/* Sequential streaming trace chips */}
              <div className="space-y-2">
                {STREAM_STEPS.map((st, idx) => {
                  const visible = idx < streamStep;
                  return (
                    <div
                      key={st.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0A0A1A]/90 px-3.5 py-2 transition-all duration-300 ${
                        visible
                          ? "translate-y-0 opacity-100"
                          : "pointer-events-none translate-y-2 opacity-20"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-white">{st.name}</p>
                        <p className="truncate text-xs text-slate-400">{st.detail}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getToneClasses(
                          st.tone
                        )}`}
                      >
                        {st.status}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Processing progress bar */}
              <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min(100, (streamStep / STREAM_STEPS.length) * 100)}%`,
                    background: "linear-gradient(90deg, #A855F7, #EC4899, #FDBA74)",
                  }}
                />
              </div>
            </div>
          </motion.div>

          {/* Right Bento: Continuously Rotating Concentric Orbital Rings */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.35, delay: 0.08, ease: EASE_SMOOTH }}
            onMouseMove={handleSpotlightMove}
            className="spotlight-card relative flex min-h-[380px] flex-col items-center justify-between overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0E0F21]/92 p-6"
          >
            <div className="relative z-10 w-full text-left">
              <h4 className="font-display text-lg font-bold text-white">
                Crafted for Real Governance
              </h4>
              <p className="mt-1 text-xs text-slate-400">
                Continuously synced AI, security, and public audit stack.
              </p>
            </div>

            <div className="relative my-4 flex h-[280px] w-[280px] items-center justify-center">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute h-40 w-40 animate-pulse rounded-full opacity-30 blur-2xl"
                style={{
                  background: "radial-gradient(circle, #A855F7 0%, #EC4899 48%, transparent 72%)",
                }}
              />

              {/* Inner Ring (24s CW) with 2 upright counter-rotating badges */}
              <div className="orbit-ring-inner absolute h-[144px] w-[144px] rounded-full border border-dashed border-purple-400/35">
                <div className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2">
                  <span className="orbit-ring-inner-item inline-block rounded-full border border-white/15 bg-[#0B0C1C]/95 px-2.5 py-1 text-xs font-semibold text-violet-200 shadow-lg">
                    LangGraph
                  </span>
                </div>
                <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2">
                  <span className="orbit-ring-inner-item inline-block rounded-full border border-white/15 bg-[#0B0C1C]/95 px-2.5 py-1 text-xs font-semibold text-emerald-300 shadow-lg">
                    DPDP
                  </span>
                </div>
              </div>

              {/* Middle Ring (34s CCW) with 2 upright counter-rotating badges */}
              <div className="orbit-ring-mid absolute h-[212px] w-[212px] rounded-full border border-white/[0.12]">
                <div className="absolute left-0 top-1/2 -translate-x-1/2 -translate-y-1/2">
                  <span className="orbit-ring-mid-item inline-block rounded-full border border-white/15 bg-[#0B0C1C]/95 px-2.5 py-1 text-xs font-semibold text-pink-200 shadow-lg">
                    Supabase
                  </span>
                </div>
                <div className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2">
                  <span className="orbit-ring-mid-item inline-block rounded-full border border-white/15 bg-[#0B0C1C]/95 px-2.5 py-1 text-xs font-semibold text-orange-200 shadow-lg">
                    Langfuse
                  </span>
                </div>
              </div>

              {/* Outer Ring (46s CW) with 2 upright counter-rotating badges */}
              <div className="orbit-ring-outer absolute h-[272px] w-[272px] rounded-full border border-dashed border-white/[0.1]">
                <div className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2">
                  <span className="orbit-ring-outer-item inline-block rounded-full border border-white/15 bg-[#0B0C1C]/95 px-2.5 py-1 text-xs font-semibold text-slate-200 shadow-lg">
                    GIS Map
                  </span>
                </div>
                <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2">
                  <span className="orbit-ring-outer-item inline-block rounded-full border border-white/15 bg-[#0B0C1C]/95 px-2.5 py-1 text-xs font-semibold text-slate-200 shadow-lg">
                    SHA-256
                  </span>
                </div>
              </div>

              {/* Center glowing NivaranAI emblem */}
              <div className="cosmic-gradient-btn relative z-10 flex h-14 w-14 items-center justify-center rounded-2xl">
                <img
                  src="/nivaran-logo-icon.png"
                  alt="NivaranAI"
                  className="h-8 w-8 rounded-lg object-contain"
                />
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* ── 3x2 FEATURE GRID WITH SCROLL BEAM ── */}
      <section className="space-y-6">
        <div className="flex flex-col items-center text-center">
          <motion.div
            aria-hidden="true"
            initial={{ scaleY: 0 }}
            whileInView={{ scaleY: 1 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: 0.5, ease: EASE_SMOOTH }}
            style={{
              transformOrigin: "top",
              background: "linear-gradient(180deg, transparent 0%, #A855F7 55%, #FDBA74 100%)",
            }}
            className="h-12 w-px"
          />
          <p className="mt-3 text-xs font-semibold uppercase tracking-[0.08em] text-violet-300">
            HackFusion 4.0 Extensions
          </p>
          <motion.h3
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.32, ease: EASE_SMOOTH }}
            className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl"
          >
            Everything a district needs — in one platform
          </motion.h3>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURE_GRID.map((feat, idx) => {
            const Icon = feat.icon;
            return (
              <motion.div
                key={feat.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.28, delay: idx * 0.04, ease: EASE_SMOOTH }}
                onMouseMove={handleSpotlightMove}
                className="spotlight-card cosmic-glass group rounded-2xl p-5 transition-all duration-150 hover:-translate-y-0.5"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-gradient-to-br from-violet-500/20 via-pink-500/15 to-orange-300/15 text-violet-200">
                  <Icon className="h-5 w-5" />
                </span>
                <h4 className="mt-4 font-display text-[15px] font-semibold text-white">
                  {feat.title}
                </h4>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  {feat.desc}
                </p>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* ── ANIMATED POWER-TOOLS BENTO ROW ── */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Left: CMD + K Quick Track with Gliding Highlight Bar */}
        <motion.div
          initial={{ opacity: 0, y: 22 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.35, ease: EASE_SMOOTH }}
          onMouseMove={handleSpotlightMove}
          className="spotlight-card rounded-2xl border border-white/[0.08] bg-[#0E0F21]/92 p-6"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Command className="h-4 w-4 text-pink-400" />
              <h4 className="font-display text-base font-bold text-white">
                Quick Track &amp; Instant Lookup
              </h4>
            </div>
            <div className="flex items-center gap-1">
              <kbd className="rounded-md border border-white/15 bg-white/[0.07] px-1.5 py-0.5 font-mono text-xs text-slate-300 shadow-[0_0_12px_rgba(168,85,247,0.2)]">
                ⌘
              </kbd>
              <kbd className="rounded-md border border-white/15 bg-white/[0.07] px-1.5 py-0.5 font-mono text-xs text-slate-300 shadow-[0_0_12px_rgba(236,72,153,0.2)]">
                K
              </kbd>
            </div>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Jump straight to any grievance ticket or workspace action.
          </p>

          <form
            onSubmit={handleCmdSubmit}
            className="mt-4 rounded-xl border border-white/12 bg-[#080917] p-3"
          >
            <div className="flex items-center gap-2 border-b border-white/[0.08] pb-2.5">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                type="text"
                aria-label="Command track GRV ID"
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Type GRV-2026-... and press Enter"
                className="w-full bg-transparent font-mono text-xs text-white placeholder:font-sans placeholder:text-slate-500 focus:outline-none"
              />
            </div>
            <div
              className="relative mt-2.5 space-y-1 text-xs"
              onMouseEnter={() => setCmdHovering(true)}
              onMouseLeave={() => setCmdHovering(false)}
            >
              {QUICK_ACTIONS.map((act, idx) => {
                const Icon = act.icon;
                const active = activeCmdIdx === idx;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onMouseEnter={() => setActiveCmdIdx(idx)}
                    onClick={() => handleQuickAction(act.id)}
                    className={`relative flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition-colors duration-200 ${
                      active ? "text-white" : "text-slate-300"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="cmd-active-bar"
                        transition={{ duration: 0.22, ease: EASE_SMOOTH }}
                        className="absolute inset-0 -z-0 rounded-lg border border-purple-400/35 bg-violet-500/15"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-2">
                      <Icon className={`h-3.5 w-3.5 ${act.color}`} />
                      {act.label}
                    </span>
                    <ArrowRight className="relative z-10 h-3.5 w-3.5 text-slate-400" />
                  </button>
                );
              })}
            </div>
          </form>
        </motion.div>

        {/* Right: Nanded District Coverage with Rotating 3D Dotted Network Sphere */}
        <motion.div
          initial={{ opacity: 0, y: 22 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.35, delay: 0.08, ease: EASE_SMOOTH }}
          onMouseMove={handleSpotlightMove}
          className="spotlight-card cosmic-dot-grid relative flex flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0E0F21]/92 p-6 sm:flex-row sm:items-center sm:gap-4"
        >
          <div className="relative z-10 flex flex-1 flex-col justify-between">
            <div>
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-orange-300" />
                <h4 className="font-display text-base font-bold text-white">
                  Nanded District Coverage
                </h4>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Low-connectivity resilience across rural &amp; urban talukas with offline queue sync and multilingual MR/HI/EN intake.
              </p>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              {[
                { icon: Globe2, label: "16 Talukas" },
                { icon: Database, label: "30 Categories" },
                { icon: WifiOff, label: "Offline Sync" },
              ].map((chip) => {
                const Icon = chip.icon;
                return (
                  <span
                    key={chip.label}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#0A0A1A]/90 px-3 py-1 text-xs font-medium text-slate-200"
                  >
                    <Icon className="h-3.5 w-3.5 text-violet-300" />
                    {chip.label}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="relative z-10 mt-4 flex shrink-0 items-center justify-center sm:mt-0">
            <CosmicGlobe className="h-[190px] w-[190px] sm:h-[210px] sm:w-[210px]" />
          </div>
        </motion.div>
      </section>

      {/* ── OFFICER CTA BANNER ── */}
      <section className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0E0F21] px-6 py-6 sm:flex sm:items-center sm:justify-between">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px"
          style={{
            background: "linear-gradient(90deg, transparent, #A855F7, #EC4899, #FDBA74, transparent)",
          }}
        />
        <div>
          <h4 className="font-display text-base font-bold text-white">
            District Officer or Administrator?
          </h4>
          <p className="mt-1 text-xs text-slate-400">
            {isSignedIn
              ? `Signed in as ${authUser.name || authUser.email}. Open your command center for Review Queue, GIS Map, Work-Orders, and Audit Logs.`
              : "Sign in to access Review Queue, Track Status, GIS Map, Work-Orders, and Audit Logs."}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenOfficer}
          className="cosmic-gradient-btn mt-4 inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-5 text-xs font-semibold sm:mt-0"
        >
          {isSignedIn ? "Open Officer Panel" : "Officer Sign In"}
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </section>
    </div>
  );
}
