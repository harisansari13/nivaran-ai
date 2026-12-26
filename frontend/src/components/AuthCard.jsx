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
      className="mx-auto max-w-md overflow-hidden rounded-2xl border border-[#36415A]/20 bg-white shadow-[0_1px_2px_rgba(54,65,90,0.04),0_12px_28px_-14px_rgba(54,65,90,0.14)]"
    >
      <div className="border-b border-[#36415A]/20 bg-[#36415A] px-6 py-4 text-white">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15">
            <Lock className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold tracking-normal text-white">
              {title}
            </h3>
            <p className="text-[11px] text-[#9ED3DC]">
              JWT Role-Based Access Control
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 p-6">
        <p className="text-xs leading-relaxed text-[#36415A]/80">{subtitle}</p>

        {error && (
          <div
            role="alert"
            className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-semibold ${
              isLockedOut
                ? "border-amber-300 bg-amber-50 text-[#92400E]"
                : "border-rose-300 bg-rose-50 text-[#BE123C]"
            }`}
          >
            {isLockedOut && <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>{error}</span>
          </div>
        )}

        <div>
          <label
            htmlFor="auth-email"
            className="mb-1.5 block text-[11px] font-semibold text-[#36415A]"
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
            className="w-full rounded-lg border-[1.5px] border-[#36415A]/45 bg-[#FCFEFE] px-3.5 py-2.5 text-xs text-[#36415A] placeholder:text-[#36415A]/45 hover:border-[#36415A]/70 focus:border-[#2A835F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
          />
        </div>

        <div>
          <label
            htmlFor="auth-password"
            className="mb-1.5 block text-[11px] font-semibold text-[#36415A]"
          >
            Password
          </label>
          <div className="relative">
            <input
              id="auth-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full rounded-lg border-[1.5px] border-[#36415A]/45 bg-[#FCFEFE] py-2.5 pl-3.5 pr-10 text-xs text-[#36415A] placeholder:text-[#36415A]/45 hover:border-[#36415A]/70 focus:border-[#2A835F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#36415A]/65 transition-colors hover:bg-[#9ED3DC]/25 hover:text-[#36415A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#36415A]"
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

        <div className="flex items-center gap-2 rounded-lg border border-[#9ED3DC] bg-[#9ED3DC]/30 px-3 py-2 text-[11px] font-medium text-[#36415A]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#2A835F]" />
          <span>Citizen intake &amp; tracking remain open without login.</span>
        </div>
      </form>
    </motion.div>
  );
}
