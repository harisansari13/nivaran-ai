import React from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Globe2,
  Lock,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { EASE_SMOOTH, SPRING_SNAPPY, STAGGER_CONTAINER, STAGGER_ITEM } from "../lib/motion";

const PROCESS_STEPS = [
  {
    num: "01",
    title: "Describe Your Issue",
    desc: "Type or speak naturally in Marathi, Hindi, or English — no complex forms required.",
    icon: MessageSquarePlus,
    accent: "text-[#0F2942]",
  },
  {
    num: "02",
    title: "Smart Review Gate",
    desc: "Verify the detected category, taluka, and priority before your ticket is submitted.",
    icon: Sparkles,
    accent: "text-[#0D7A5F]",
  },
  {
    num: "03",
    title: "Direct Dept Routing",
    desc: "Dispatched automatically to the responsible Nanded district office with SLA tracking.",
    icon: Building2,
    accent: "text-[#0F2942]",
  },
  {
    num: "04",
    title: "Verified Resolution",
    desc: "Track live progress, inspect proof of work, or reopen if the issue persists.",
    icon: CheckCircle2,
    accent: "text-[#0D7A5F]",
  },
];

const TRUST_PILLS = [
  { icon: Globe2, label: "Marathi · Hindi · English" },
  { icon: ShieldCheck, label: "Tamper-Evident Audit Ledger" },
  { icon: Lock, label: "Sensitive Case Identity Shield" },
];

export default function LandingPage({ onStartComplaint, onOpenOfficer }) {
  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-4">
      {/* Hero Section — Clean Enterprise Gov-Tech */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: EASE_SMOOTH }}
        className="rounded-2xl border border-[#E2E8EE] bg-white px-6 py-8 shadow-[0_1px_2px_rgba(16,43,67,0.04)] sm:px-10 sm:py-10"
      >
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#E2E8EE] bg-[#F5F8FA] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#102B43]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10866B]" />
            Nanded District Civic Redressal
          </span>

          <h2 className="mt-4 font-display text-[28px] font-bold leading-[1.2] tracking-[-0.025em] text-[#102B43] sm:text-[36px]">
            Public grievances, resolved with{" "}
            <span className="text-[#10866B]">clarity &amp; trust</span>.
          </h2>

          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[#667786] sm:text-[15px]">
            Submit a civic complaint in under a minute by text or voice. Every case is
            routed directly to the responsible district department with clear SLA timelines.
          </p>

          <div className="mt-6 flex items-center justify-center">
            <motion.button
              type="button"
              onClick={onStartComplaint}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              transition={{ duration: 0.14 }}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#102B43] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#163A59] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10866B]/50 focus-visible:ring-offset-2"
            >
              <Send className="h-4 w-4 text-[#DCEBF3]" />
              Instant Complaint
              <ArrowRight className="h-4 w-4" />
            </motion.button>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            {TRUST_PILLS.map((pill) => {
              const Icon = pill.icon;
              return (
                <span
                  key={pill.label}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8EE] bg-[#F5F8FA] px-2.5 py-1 text-[11px] font-medium text-[#667786]"
                >
                  <Icon className="h-3.5 w-3.5 text-[#10866B]" />
                  {pill.label}
                </span>
              );
            })}
          </div>
        </div>
      </motion.section>

      {/* How It Works — Equal-Height Enterprise 4-Step Cards */}
      <section className="space-y-4">
        <div className="flex flex-col items-start justify-between gap-1 sm:flex-row sm:items-end">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#10866B]">
              4-Step Process
            </p>
            <h3 className="mt-0.5 font-display text-lg font-bold tracking-[-0.015em] text-[#102B43] sm:text-xl">
              How It Works
            </h3>
          </div>
          <p className="text-xs text-[#667786]">
            No login required for citizens · Marathi, Hindi, or English
          </p>
        </div>

        <motion.div
          variants={STAGGER_CONTAINER}
          initial="hidden"
          animate="visible"
          className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {PROCESS_STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <motion.div
                key={step.num}
                variants={STAGGER_ITEM}
                className="flex h-full flex-col justify-between rounded-xl border border-[#E2E8EE] bg-white p-5 transition-colors duration-150 hover:border-[#10866B]/40"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8EE] bg-[#F5F8FA]">
                      <Icon className="h-4 w-4 text-[#102B43]" />
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-[#667786] tabular-nums">
                      {step.num}
                    </span>
                  </div>
                  <h4 className="mt-4 font-display text-[15px] font-semibold text-[#172B3A]">
                    {step.title}
                  </h4>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-[#667786]">
                    {step.desc}
                  </p>
                </div>
              </motion.div>
            );
          })}
        </motion.div>
      </section>

      {/* Compact Officer Access Strip */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: EASE_SMOOTH }}
        className="flex flex-col items-start justify-between gap-4 rounded-xl border border-[#102B43] bg-[#102B43] px-6 py-4 text-white sm:flex-row sm:items-center"
      >
        <div>
          <h4 className="font-display text-[15px] font-semibold text-white">
            District Officer or Administrator?
          </h4>
          <p className="mt-0.5 text-xs text-white/75">
            Sign in to access Review Queue, Track Status, GIS Map, Work-Orders, and Audit Logs.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenOfficer}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-[#10866B] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0C6B55] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          Officer Login
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </motion.section>
    </div>
  );
}
