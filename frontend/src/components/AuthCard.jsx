import React, { useState } from "react";
import { motion } from "framer-motion";
import { KeyRound, Lock, ShieldCheck } from "lucide-react";
import { api } from "../api";
import { EASE_SMOOTH } from "../lib/motion";
import { DisplacementButton, KineticLoader } from "./ui/Primitives";

export default function AuthCard({
  title = "Officer & Admin Sign-In",
  subtitle = "Sign in with your district Officer or Administrator credentials to access protected review queues and audit logs.",
  onAuthenticated,
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError("Please enter both email and password.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await api.login(email.trim(), password);
      onAuthenticated?.(res.user);
    } catch (err) {
      setError(err.message || "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: EASE_SMOOTH }}
      className="mx-auto max-w-md overflow-hidden rounded-2xl border border-[#CBD8D2] bg-white shadow-[0_2px_10px_rgba(15,23,42,0.06),0_12px_28px_-12px_rgba(4,120,87,0.12)]"
    >
      <div className="border-b border-[#CBD8D2] bg-gradient-to-r from-[#065F46] to-[#0F766E] px-6 py-4 text-white">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15">
            <Lock className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold tracking-normal text-white">
              {title}
            </h3>
            <p className="text-[11px] text-emerald-100">
              JWT Role-Based Access Control
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 p-6">
        <p className="text-xs leading-relaxed text-slate-600">{subtitle}</p>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-900"
          >
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="auth-email"
            className="mb-1.5 block text-[11px] font-semibold text-slate-700"
          >
            Official Email
          </label>
          <input
            id="auth-email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="officer@nivaran.local"
            className="w-full rounded-lg border border-[#CBD5E1] bg-[#F4F7F6] px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        <div>
          <label
            htmlFor="auth-password"
            className="mb-1.5 block text-[11px] font-semibold text-slate-700"
          >
            Password
          </label>
          <input
            id="auth-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            className="w-full rounded-lg border border-[#CBD5E1] bg-[#F4F7F6] px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        <DisplacementButton
          type="submit"
          variant="primary"
          disabled={loading}
          className="w-full py-2.5"
        >
          {loading ? (
            <KineticLoader label="Verifying Credentials" />
          ) : (
            <>
              <KeyRound className="h-3.5 w-3.5" />
              Sign In to Command Center
            </>
          )}
        </DisplacementButton>

        <div className="flex items-center gap-2 rounded-lg border border-[#CBD8D2] bg-[#F4F7F6] px-3 py-2 text-[11px] text-slate-600">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
          <span>Citizen intake &amp; tracking remain open without login.</span>
        </div>
      </form>
    </motion.div>
  );
}
