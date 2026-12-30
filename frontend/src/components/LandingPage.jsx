import React, { useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Building2,
  Camera,
  CheckCircle2,
  GitBranch,
  Globe2,
  Lock,
  MessageSquarePlus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  WifiOff,
} from "lucide-react";
import { EASE_SMOOTH, STAGGER_CONTAINER, STAGGER_ITEM } from "../lib/motion";

const PROCESS_STEPS = [
  {
    num: "01",
    title: "Describe Your Issue",
    desc: "Type or speak naturally in Marathi, Hindi, or English — no complex forms required.",
    icon: MessageSquarePlus,
  },
  {
    num: "02",
    title: "Smart Review Gate",
    desc: "Verify the detected category, taluka, and priority before your ticket is submitted.",
    icon: Sparkles,
  },
  {
    num: "03",
    title: "Direct Dept Routing",
    desc: "Dispatched automatically to the responsible Nanded district office with SLA tracking.",
    icon: Building2,
  },
  {
    num: "04",
    title: "Verified Resolution",
    desc: "Track live progress, inspect proof of work, or reopen if the issue persists.",
    icon: CheckCircle2,
  },
];

const GOVERNANCE_CAPABILITIES = [
  {
    icon: WifiOff,
    title: "Zero-Login & Offline Safe",
    desc: "Draft auto-save and IndexedDB retry queue with single-ticket idempotency.",
  },
  {
    icon: Lock,
    title: "DPDP Identity Shield",
    desc: "Automatic phone, ID, and locality redaction for sensitive grievances.",
  },
  {
    icon: GitBranch,
    title: "5-Agent Transparent Routing",
    desc: "Structured multi-agent pipeline with full trace observability on every case.",
  },
  {
    icon: Camera,
    title: "Field Photo Verification",
    desc: "Before/after comparison with hash-based anti-spoofing and fair uncertainty flags.",
  },
  {
    icon: TrendingUp,
    title: "Recurring Hotspot Detection",
    desc: "Separates one-day bursts from chronic post-repair infrastructure faults.",
  },
  {
    icon: ShieldCheck,
    title: "Tamper-Evident Audit & SLA Ladder",
    desc: "Append-only SHA-256 ledger, automated escalation, and citizen reopen rights.",
  },
];

const TRUST_PILLS = [
  { icon: Globe2, label: "Marathi · Hindi · English" },
  { icon: ShieldCheck, label: "Tamper-Evident Audit Ledger" },
  { icon: Lock, label: "Sensitive Case Identity Shield" },
];

export default function LandingPage({
  authUser,
  onStartComplaint,
  onTrackTicket,
  onOpenOfficer,
}) {
  const isSignedIn = Boolean(authUser);
  const [quickTrackId, setQuickTrackId] = useState("");

  const handleQuickTrack = (e) => {
    e.preventDefault();
    const clean = quickTrackId.trim().toUpperCase();
    if (!clean) return;
    onTrackTicket?.(clean);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 pb-4">
      {/* Elevated Hero Section with Subtle Civic Dot-Grid & Soft Emerald/Navy Ambient Backdrop */}
      <motion.section
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: EASE_SMOOTH }}
        className="relative overflow-hidden rounded-2xl border border-[#E2E8EE] bg-white px-6 py-8 shadow-[0_12px_36px_-22px_rgba(15,41,66,0.22)] sm:px-10 sm:py-10"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 60% 55% at 15% 0%, rgba(16, 185, 129, 0.08), transparent 70%), radial-gradient(ellipse 55% 50% at 85% 10%, rgba(15, 41, 66, 0.06), transparent 70%), radial-gradient(rgba(15, 41, 66, 0.07) 1px, transparent 1px)",
          backgroundSize: "100% 100%, 100% 100%, 22px 22px",
        }}
      >
        <div className="relative mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#CBD5E1] bg-white/90 px-3 py-1 text-xs font-semibold uppercase tracking-[0.05em] text-[#0F2942] shadow-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
            Nanded District Civic Redressal
          </span>

          <h2 className="mt-4 font-display text-[28px] font-bold leading-[1.18] tracking-[-0.025em] text-[#0F2942] [text-wrap:balance] sm:text-[38px]">
            Public grievances, resolved with{" "}
            <span className="text-[#0A6651]">clarity &amp; trust</span>.
          </h2>

          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[#475569] sm:text-[15px]">
            Submit a civic complaint in under a minute by text or voice. Every case is
            routed directly to the responsible district department with clear SLA timelines.
          </p>

          {/* Dual Action Row: Primary Instant Complaint + Inline Quick Track */}
          <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={onStartComplaint}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#0F2942] px-6 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#173B5E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 focus-visible:ring-offset-2"
            >
              <Send className="h-4 w-4 text-[#DCEBF3]" />
              Instant Complaint
              <ArrowRight className="h-4 w-4" />
            </button>

            <form
              onSubmit={handleQuickTrack}
              className="flex h-11 items-center rounded-lg border border-[#CBD5E1] bg-white p-1 shadow-sm focus-within:border-[#10B981] focus-within:ring-2 focus-within:ring-[#10B981]/20"
            >
              <Search className="ml-2 h-4 w-4 shrink-0 text-[#64748B]" />
              <input
                type="text"
                aria-label="Track grievance reference ID"
                value={quickTrackId}
                onChange={(e) => setQuickTrackId(e.target.value)}
                placeholder="Track GRV-2026-..."
                className="w-full min-w-[140px] bg-transparent px-2 font-mono text-xs text-[#0F2942] placeholder:font-sans placeholder:text-[#64748B] focus:outline-none sm:w-44"
              />
              <button
                type="submit"
                disabled={!quickTrackId.trim()}
                className="inline-flex h-8 shrink-0 items-center rounded-md bg-[#0A6651] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#084F3F] disabled:cursor-not-allowed disabled:bg-[#E2E8EE] disabled:text-[#64748B]"
              >
                Track
              </button>
            </form>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            {TRUST_PILLS.map((pill) => {
              const Icon = pill.icon;
              return (
                <span
                  key={pill.label}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white/90 px-2.5 py-1 text-xs font-medium text-[#334155] transition-colors duration-150 hover:border-[#10B981]/60 hover:bg-[#ECFDF5]/60"
                >
                  <Icon className="h-3.5 w-3.5 text-[#0A6651]" />
                  {pill.label}
                </span>
              );
            })}
          </div>
        </div>
      </motion.section>

      {/* Refined 4-Step Process (How It Works) with Desktop Connectors */}
      <section className="space-y-4">
        <div className="flex flex-col items-start justify-between gap-1 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[#0A6651]">
              4-Step Process
            </p>
            <h3 className="mt-0.5 font-display text-lg font-bold tracking-[-0.015em] text-[#0F2942] sm:text-xl">
              How It Works
            </h3>
          </div>
          <p className="text-xs text-[#475569]">
            No login required for citizens · Marathi, Hindi, or English
          </p>
        </div>

        <motion.div
          variants={STAGGER_CONTAINER}
          initial="hidden"
          animate="visible"
          className="relative grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {/* Subtle desktop connector line behind step cards */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-9 hidden h-px bg-[#CBD5E1] lg:block"
          />
          {PROCESS_STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <motion.div
                key={step.num}
                variants={STAGGER_ITEM}
                className="relative z-10 flex h-full flex-col rounded-xl border border-[#E2E8EE] bg-white p-5 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#10B981]/50 hover:shadow-[0_8px_22px_-14px_rgba(15,41,66,0.18)]"
              >
                <div className="flex items-center justify-between">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8EE] bg-[#F5F8FA]">
                    <Icon className="h-4 w-4 text-[#0F2942]" />
                  </div>
                  <span className="font-mono text-xs font-semibold text-[#475569] tabular-nums">
                    {step.num}
                  </span>
                </div>
                <h4 className="mt-4 font-display text-[15px] font-semibold text-[#172B3A]">
                  {step.title}
                </h4>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[#475569]">
                  {step.desc}
                </p>
              </motion.div>
            );
          })}
        </motion.div>
      </section>

      {/* Compact "Built for Accountable Governance" 3x2 Bento Grid */}
      <section className="space-y-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[#0A6651]">
            Platform Safeguards
          </p>
          <h3 className="mt-0.5 font-display text-lg font-bold tracking-[-0.015em] text-[#0F2942] sm:text-xl">
            Built for Accountable Governance
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {GOVERNANCE_CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div
                key={cap.title}
                className="flex items-start gap-3.5 rounded-xl border border-[#E2E8EE] bg-white p-4 transition-colors duration-150 hover:border-[#10B981]/45"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#A7F3D0]/70 bg-[#ECFDF5]">
                  <Icon className="h-4 w-4 text-[#0A6651]" />
                </span>
                <div className="min-w-0">
                  <h4 className="font-display text-sm font-semibold text-[#0F2942]">
                    {cap.title}
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                    {cap.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* District Officer CTA Banner */}
      <motion.section
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: EASE_SMOOTH }}
        className="flex flex-col items-start justify-between gap-4 rounded-xl border border-[#0F2942] bg-[#0F2942] px-6 py-5 text-white sm:flex-row sm:items-center"
      >
        <div>
          <h4 className="font-display text-base font-semibold text-white">
            District Officer or Administrator?
          </h4>
          <p className="mt-0.5 text-xs text-white/80">
            {isSignedIn
              ? `Signed in as ${authUser.name || authUser.email}. Open your dashboard for Review Queue, GIS Map, Work-Orders, and Audit Logs.`
              : "Sign in to access Review Queue, Track Status, GIS Map, Work-Orders, and Audit Logs."}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenOfficer}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-[#0A6651] px-4 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#084F3F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          {isSignedIn ? "Open Officer Panel" : "Officer Sign In"}
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </motion.section>
    </div>
  );
}
