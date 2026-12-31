import React, { useState } from "react";
import { motion } from "framer-motion";
import { Eye, EyeOff, KeyRound, Lock, ShieldAlert, ShieldCheck } from "lucide-react";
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
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isLockedOut, setIsLockedOut] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setIsLockedOut(false);
      setError("Please enter both email and password.");
      return;
    }
    setLoading(true);
    setError("");
    setIsLockedOut(false);
    try {
      const res = await api.login(email.trim(), password);
      onAuthenticated?.(res.user);
    } catch (err) {
      if (err?.status === 429) {
        setIsLockedOut(true);
        const retryMsg = err?.retryAfter
          ? `Too many failed attempts. Please wait ${err.retryAfter}s before trying again.`
          : err.message || "Too many login attempts. Please retry shortly.";
        setError(retryMsg);
      } else {
        setIsLockedOut(false);
        setError(err.message || "Authentication failed.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: EASE_SMOOTH }}
      className="mx-auto max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#0E0F21] shadow-[0_1px_2px_rgba(15,41,66,0.04),0_12px_28px_-14px_rgba(15,41,66,0.14)]"
    >
      <div className="border-b border-white/10 bg-[#14162E] px-6 py-4 text-white">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.10]">
            <Lock className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold tracking-normal text-white">
              {title}
            </h3>
            <p className="text-[11px] text-violet-200">
              JWT Role-Based Access Control
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4 p-6">
        <p className="text-xs leading-relaxed text-slate-300">{subtitle}</p>

        {error && (
          <div
            id="auth-form-error"
            role="alert"
            className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-semibold ${
              isLockedOut
                ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
                : "border-rose-500/35 bg-rose-500/15 text-rose-300"
            }`}
          >
            {isLockedOut && <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>{error}</span>
          </div>
        )}

        <div>
          <label
            htmlFor="auth-email"
            className="mb-1.5 block text-[11px] font-semibold text-slate-100"
          >
            Official Email
          </label>
          <input
            id="auth-email"
            type="email"
            autoComplete="off"
            aria-invalid={Boolean(error && !email.trim())}
            aria-describedby={error ? "auth-form-error" : undefined}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="officer@nivaran.local"
            className="w-full rounded-lg border-[1.5px] border-white/15 bg-[#0B0C1C] px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 hover:border-purple-400/50/70 focus:border-emerald-500/50 focus:bg-[#111226] focus:outline-none focus:ring-2 focus:ring-purple-500/20"
          />
        </div>

        <div>
          <label
            htmlFor="auth-password"
            className="mb-1.5 block text-[11px] font-semibold text-slate-100"
          >
            Password
          </label>
          <div className="relative">
            <input
              id="auth-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              aria-invalid={Boolean(error && !password)}
              aria-describedby={error ? "auth-form-error" : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full rounded-lg border-[1.5px] border-white/15 bg-[#0B0C1C] py-2.5 pl-3.5 pr-10 text-xs text-slate-100 placeholder:text-slate-500 hover:border-purple-400/50/70 focus:border-emerald-500/50 focus:bg-[#111226] focus:outline-none focus:ring-2 focus:ring-purple-500/20"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition-colors hover:bg-violet-500/10 hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F2942]"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <DisplacementButton
          type="submit"
          variant="emerald"
          disabled={loading}
          className="w-full py-2.5"
        >
          {loading ? (
            <KineticLoader label="Verifying Credentials" />
          ) : (
            <>
              <KeyRound className="h-3.5 w-3.5" />
              Sign In to Officer Panel
            </>
          )}
        </DisplacementButton>

        <div className="flex items-center gap-2 rounded-lg border border-white/12 bg-violet-500/10 px-3 py-2 text-[11px] font-medium text-slate-100">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
          <span>Citizen intake &amp; tracking remain open without login.</span>
        </div>
      </form>
    </motion.div>
  );
}
