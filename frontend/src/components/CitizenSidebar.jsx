import React, { useMemo, useState } from "react";
import {
  FileText,
  PanelLeftClose,
  Plus,
  Search,
  WifiOff,
  X,
} from "lucide-react";

function formatRelativeTime(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const diffMs = Math.max(0, Date.now() - dt.getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function getStatusBadgeMeta(rawStatus) {
  const s = String(rawStatus || "").toUpperCase();
  if (["RESOLVED", "VERIFIED_RESOLVED", "AUTO_RESOLVED", "CLOSED"].includes(s)) {
    return {
      label: "Resolved",
      dot: "bg-emerald-400",
      pill: "text-emerald-300 bg-emerald-500/15 border-emerald-500/30",
    };
  }
  if (["DISPUTED_REOPENED", "ESCALATED", "LOOP_ESCALATED"].includes(s)) {
    return {
      label: "Escalated",
      dot: "bg-rose-400",
      pill: "text-rose-300 bg-rose-500/15 border-rose-500/30",
    };
  }
  if (["HUMAN_REVIEW", "IN_PROGRESS", "PROPOSED_RESOLUTION", "OPEN"].includes(s)) {
    return {
      label: "In Review",
      dot: "bg-amber-400",
      pill: "text-amber-300 bg-amber-500/15 border-amber-500/30",
    };
  }
  return {
    label: "Submitted",
    dot: "bg-violet-400",
    pill: "text-violet-300 bg-violet-500/15 border-violet-500/30",
  };
}

export default function CitizenSidebar({
  isOpen,
  mobileOpen,
  onCloseMobile,
  onCollapseDesktop,
  onNewComplaint,
  recentTickets = [],
  offlineOutbox = [],
  activeTicketId = "",
  onSelectTicket,
  hasDraft = false,
}) {
  const [search, setSearch] = useState("");

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return recentTickets;
    return recentTickets.filter((t) => {
      const hay = [t.grievance_id, t.summary, t.category, t.taluka, t.status]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [recentTickets, search]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const val = search.trim();
    if (!val) return;
    onSelectTicket?.(val.toUpperCase());
    onCloseMobile?.();
  };

  const sidebarBody = (
    <div className="flex h-full flex-col bg-[#090A17] text-slate-100">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-3 py-3">
        <span className="text-xs font-bold tracking-tight text-white">
          My Complaints
        </span>
        <button
          type="button"
          onClick={onCollapseDesktop}
          aria-label="Collapse complaints sidebar"
          className="hidden h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/10 hover:text-white lg:inline-flex"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close complaints drawer"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-2.5 px-3 pt-3">
        <button
          type="button"
          onClick={() => {
            onNewComplaint?.();
            onCloseMobile?.();
          }}
          className="cosmic-gradient-btn flex h-10 w-full items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold text-white transition-all duration-150"
        >
          <Plus className="h-4 w-4" />
          New Complaint
        </button>

        <form onSubmit={handleSearchSubmit} className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            aria-label="Search GRV ID or issue"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search GRV ID or issue..."
            className="h-9 w-full rounded-lg border border-white/10 bg-[#0E0F21] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-purple-400/50 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
          />
        </form>
      </div>

      <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto px-2.5 pb-3">
        {offlineOutbox.length > 0 && (
          <div className="mb-2 space-y-1.5">
            <p className="px-1.5 text-xs font-semibold text-amber-300">
              Pending Sync ({offlineOutbox.length})
            </p>
            {offlineOutbox.map((item, idx) => (
              <div
                key={item.idempotency_key || idx}
                className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs"
              >
                <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                  <WifiOff className="h-3 w-3 shrink-0" />
                  Offline Queued
                </span>
                <p className="mt-1 truncate text-xs text-amber-100/85">
                  {item.payload?.complaint_text || "Queued civic complaint"}
                </p>
              </div>
            ))}
          </div>
        )}

        {filteredTickets.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-4 py-8 text-center">
            <FileText className="h-5 w-5 text-slate-500" />
            <p className="mt-2 text-xs font-medium text-slate-400">
              {search.trim()
                ? "No matching tickets. Press Enter to track this GRV ID."
                : "Your filed complaints will appear here"}
            </p>
          </div>
        ) : (
          filteredTickets.map((t) => {
            const isSelected = activeTicketId === t.grievance_id;
            const meta = getStatusBadgeMeta(t.status);
            return (
              <button
                key={t.grievance_id}
                type="button"
                onClick={() => {
                  onSelectTicket?.(t.grievance_id);
                  onCloseMobile?.();
                }}
                className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors duration-150 ${
                  isSelected
                    ? "border-purple-400/40 bg-violet-500/15"
                    : "border-transparent hover:border-white/10 hover:bg-white/[0.05]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-xs font-semibold text-white tabular-nums">
                    {t.grievance_id}
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">
                    {formatRelativeTime(t.createdAt)}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-slate-300">
                  {t.summary || t.category || "Civic grievance"}
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                  <span className="truncate rounded bg-white/[0.07] px-1.5 py-0.5 text-xs font-medium text-slate-300">
                    {t.taluka || t.category || "Nanded"}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${meta.pill}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                    {meta.label}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>

      <div className="border-t border-white/[0.08] bg-[#0B0C1C] px-3 py-3 text-xs">
        {hasDraft && (
          <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/15 px-2.5 py-1.5 font-medium text-amber-300">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Unfinished draft saved
          </div>
        )}
        <p className="font-semibold text-white">Nanded District</p>
        <p className="text-slate-400">Zero-Login Citizen Portal</p>
      </div>
    </div>
  );

  return (
    <>
      {isOpen && (
        <aside
          aria-label="Citizen Problem History"
          className="hidden h-[calc(100vh-5.5rem)] w-[272px] shrink-0 overflow-hidden rounded-2xl border border-white/[0.08] lg:sticky lg:top-[76px] lg:block"
        >
          {sidebarBody}
        </aside>
      )}

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close drawer backdrop"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
          />
          <aside
            aria-label="Citizen Problem History Drawer"
            className="relative z-10 h-full w-[280px] max-w-[85vw] border-r border-white/10 shadow-2xl"
          >
            {sidebarBody}
          </aside>
        </div>
      )}
    </>
  );
}
