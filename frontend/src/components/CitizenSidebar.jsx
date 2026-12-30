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
      dot: "bg-[#10B981]",
      pill: "text-[#047857] bg-[#ECFDF5] border-[#A7F3D0]",
    };
  }
  if (["DISPUTED_REOPENED", "ESCALATED", "LOOP_ESCALATED"].includes(s)) {
    return {
      label: "Escalated",
      dot: "bg-[#BE123C]",
      pill: "text-[#BE123C] bg-rose-50 border-rose-200",
    };
  }
  if (["HUMAN_REVIEW", "IN_PROGRESS", "PROPOSED_RESOLUTION", "OPEN"].includes(s)) {
    return {
      label: "In Review",
      dot: "bg-[#D97706]",
      pill: "text-[#92400E] bg-amber-50 border-amber-200",
    };
  }
  return {
    label: "Submitted",
    dot: "bg-[#0F2942]",
    pill: "text-[#0F2942] bg-[#F1F5F9] border-[#CBD5E1]",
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
    <div className="flex h-full flex-col bg-[#F8FAFC] text-[#0F2942]">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-[#E2E8EE] px-3 py-3">
        <span className="text-xs font-bold tracking-tight text-[#0F2942]">
          My Complaints
        </span>
        <button
          type="button"
          onClick={onCollapseDesktop}
          aria-label="Collapse complaints sidebar"
          className="hidden h-7 w-7 items-center justify-center rounded-md text-[#475569] transition-colors hover:bg-[#E2E8EE]/70 hover:text-[#0F2942] lg:inline-flex"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close complaints drawer"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#475569] transition-colors hover:bg-[#E2E8EE]/70 hover:text-[#0F2942] lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary CTA & Search */}
      <div className="space-y-2.5 px-3 pt-3">
        <button
          type="button"
          onClick={() => {
            onNewComplaint?.();
            onCloseMobile?.();
          }}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#0F2942] px-3 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#173B5E]"
        >
          <Plus className="h-4 w-4" />
          New Complaint
        </button>

        <form onSubmit={handleSearchSubmit} className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
          <input
            type="text"
            aria-label="Search GRV ID or issue"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search GRV ID or issue..."
            className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white pl-8 pr-3 text-xs text-[#0F2942] placeholder:text-[#64748B] focus:border-[#10B981] focus:outline-none focus:ring-2 focus:ring-[#10B981]/20"
          />
        </form>
      </div>

      {/* History List */}
      <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto px-2.5 pb-3">
        {/* Extension 05: Pending Offline Queued Submissions */}
        {offlineOutbox.length > 0 && (
          <div className="mb-2 space-y-1.5">
            <p className="px-1.5 text-xs font-semibold text-[#92400E]">
              Pending Sync ({offlineOutbox.length})
            </p>
            {offlineOutbox.map((item, idx) => (
              <div
                key={item.idempotency_key || idx}
                className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#92400E]">
                    <WifiOff className="h-3 w-3 shrink-0" />
                    Offline Queued
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-[#78350F]">
                  {item.payload?.complaint_text || "Queued civic complaint"}
                </p>
              </div>
            ))}
          </div>
        )}

        {filteredTickets.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white/70 px-4 py-8 text-center">
            <FileText className="h-5 w-5 text-[#94A3B8]" />
            <p className="mt-2 text-xs font-medium text-[#475569]">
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
                    ? "border-[#0F2942]/25 bg-white shadow-sm"
                    : "border-transparent hover:border-[#E2E8EE] hover:bg-white/80"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-xs font-semibold text-[#0F2942] tabular-nums">
                    {t.grievance_id}
                  </span>
                  <span className="shrink-0 text-xs text-[#64748B]">
                    {formatRelativeTime(t.createdAt)}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-[#334155]">
                  {t.summary || t.category || "Civic grievance"}
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                  <span className="truncate rounded bg-[#F1F5F9] px-1.5 py-0.5 text-xs font-medium text-[#475569]">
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

      {/* Sidebar Footer */}
      <div className="border-t border-[#E2E8EE] bg-white px-3 py-3 text-xs">
        {hasDraft && (
          <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 font-medium text-[#92400E]">
            <span className="h-2 w-2 rounded-full bg-[#D97706]" />
            Unfinished draft saved
          </div>
        )}
        <p className="font-semibold text-[#0F2942]">Nanded District</p>
        <p className="text-[#64748B]">Zero-Login Citizen Portal</p>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible Sidebar */}
      {isOpen && (
        <aside
          aria-label="Citizen Problem History"
          className="hidden h-[calc(100vh-5.5rem)] w-[272px] shrink-0 overflow-hidden rounded-2xl border border-[#E2E8EE] lg:sticky lg:top-[80px] lg:block"
        >
          {sidebarBody}
        </aside>
      )}

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close drawer backdrop"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-[#0F2942]/35 backdrop-blur-[1px]"
          />
          <aside
            aria-label="Citizen Problem History Drawer"
            className="relative z-10 h-full w-[280px] max-w-[85vw] border-r border-[#E2E8EE] shadow-xl"
          >
            {sidebarBody}
          </aside>
        </div>
      )}
    </>
  );
}
