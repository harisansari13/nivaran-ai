import React from "react";

export default class ErrorBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    // Keep diagnostics local; citizen-facing UI must not expose a stack trace.
    console.error("NivaranAI UI error", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#060611] px-6 text-center text-slate-100">
        <section className="max-w-md rounded-2xl border border-white/10 bg-white/[0.04] p-8">
          <h1 className="text-xl font-semibold">NivaranAI is still safe</h1>
          <p className="mt-3 text-sm text-slate-400">This view encountered a temporary display error. Refresh to continue; saved complaints remain protected.</p>
          <button className="mt-6 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold" onClick={() => window.location.reload()}>Refresh</button>
        </section>
      </main>
    );
  }
}
