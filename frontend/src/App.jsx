import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { Home, LayoutDashboard, Lock, Menu, X } from "lucide-react";
import {
  API_BASE_URL,
  api,
  clearAuthSession,
  getAuthToken,
  getStoredUser,
  onUnauthorized,
} from "./api";
import CitizenPortal from "./components/CitizenPortal";
import { FolderIcon } from "./components/FolderIcon";
import LandingPage from "./components/LandingPage";
import OfficerDashboard from "./components/OfficerDashboard";
import TraceModal from "./components/TraceModal";
import { SpotlightNavbar } from "./components/ui/Primitives";
import { EASE_SMOOTH, TAB_PAGE_VARIANTS } from "./lib/motion";

export default function App() {
  const [activeTab, setActiveTab] = useState("home");
  const [initialTrackId, setInitialTrackId] = useState("");
  const [folderAnimKey, setFolderAnimKey] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authUser, setAuthUser] = useState(() => getStoredUser());
  const [health, setHealth] = useState(null);
  const [categories, setCategories] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [grievances, setGrievances] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [workOrders, setWorkOrders] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [activeTrace, setActiveTrace] = useState(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    const unsub = onUnauthorized(() => {
      setAuthUser(null);
      setGrievances([]);
      setIncidents([]);
      setWorkOrders([]);
      setAuditLogs([]);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (getAuthToken()) {
      api
        .me()
        .then((res) => {
          if (res?.user) setAuthUser(res.user);
        })
        .catch(() => {
          clearAuthSession();
          setAuthUser(null);
        });
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [h, cats, depts, stats] = await Promise.all([
        api.health(),
        api.getCategories(),
        api.getDepartments(),
        api.getAnalytics(),
      ]);
      setHealth(h);
      setCategories(cats.categories || []);
      setDepartments(depts.departments || []);
      setAnalytics(stats);

      if (getAuthToken()) {
        const [grvs, incs, wos, logs] = await Promise.all([
          api.listGrievances(),
          api.listIncidents(),
          api.listWorkOrders(),
          api.listAuditLogs(),
        ]);
        setGrievances(grvs.grievances || []);
        setIncidents(incs.incidents || []);
        setWorkOrders(wos.work_orders || []);
        setAuditLogs(logs.audit_logs || []);
      } else {
        setGrievances([]);
        setIncidents([]);
        setWorkOrders([]);
        setAuditLogs([]);
      }
      setLoadError("");
    } catch (err) {
      const target = API_BASE_URL || "http://127.0.0.1:8000";
      setLoadError(
        `Backend unreachable (${err.message}). Verify FastAPI is running at ${target}.`
      );
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll, authUser]);

  const handleAuthenticated = (user) => {
    setAuthUser(user);
    refreshAll();
  };

  const handleSignOut = () => {
    clearAuthSession();
    setAuthUser(null);
    setGrievances([]);
    setIncidents([]);
    setWorkOrders([]);
    setAuditLogs([]);
  };

  const handleOpenTrace = async (grievanceId, inlineReceipt = null) => {
    if (inlineReceipt?.trace_spans) {
      setActiveTrace({
        grievance_id: grievanceId,
        trace_id: inlineReceipt.trace_id || "inline",
        langfuse_trace_url: inlineReceipt.langfuse_trace_url,
        spans: inlineReceipt.trace_spans,
      });
      return;
    }
    try {
      const trace = await api.getTrace(grievanceId);
      setActiveTrace(trace);
    } catch (err) {
      setLoadError(err.message);
    }
  };

  const activeOfficerQueueCount = authUser
    ? grievances.filter(
        (g) =>
          !["RESOLVED", "AUTO_RESOLVED", "VERIFIED_RESOLVED", "CLOSED"].includes(
            (g.status || "").toUpperCase()
          )
      ).length
    : null;

  const citizenNavTabs = [
    {
      id: "home",
      label: "Home",
      icon: Home,
    },
    {
      id: "citizen",
      label: "Instant Complaint",
      renderIcon: ({ className }) => (
        <FolderIcon size={17} playKey={folderAnimKey} className={className} />
      ),
      onHover: () => setFolderAnimKey((k) => k + 1),
    },
  ];

  const officerNavTab = {
    id: "officer",
    label: authUser ? "Officer Panel" : "Officer Login",
    badge: activeOfficerQueueCount,
    badgeDot: !authUser,
    badgeTitle: authUser
      ? "Pending officer reviews"
      : "Officer sign-in required",
    icon: authUser ? LayoutDashboard : Lock,
  };

  const mobileNavTabs = [...citizenNavTabs, officerNavTab];

  const handleSelectTab = (tabId) => {
    if (tabId === "citizen") {
      setFolderAnimKey((k) => k + 1);
    }
    setActiveTab(tabId);
    setMobileMenuOpen(false);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="civic-canvas-bg flex min-h-screen w-full flex-col text-[#172B3A]">
        <header className="sticky top-0 z-30 w-full border-b border-[#E2E8EE] bg-white/95 backdrop-blur-sm">
          <div className="mx-auto flex h-[68px] w-full max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-8">
            {/* Left: Brand */}
            <button
              type="button"
              onClick={() => handleSelectTab("home")}
              className="flex shrink-0 items-center gap-2.5 text-left transition-opacity hover:opacity-90"
            >
              <img
                src="/nivaran-logo-icon.png"
                alt="NivaranAI logo"
                className="h-9 w-9 shrink-0 object-contain"
              />
              <div className="leading-tight">
                <h1 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#0F2942]">
                  Nivaran<abbr title="Artificial Intelligence" className="no-underline text-[#0A6651]">AI</abbr>
                </h1>
                <p className="hidden text-xs font-medium text-[#475569] sm:block">
                  Nanded District · Civic Redressal
                </p>
              </div>
            </button>

            {/* Center (Desktop >= md): Citizen Navigation Only (Uncluttered) */}
            <div className="hidden items-center md:flex">
              <SpotlightNavbar
                tabs={citizenNavTabs}
                activeTab={activeTab}
                onSelect={handleSelectTab}
              />
            </div>

            {/* Far Right (Desktop >= md): Balanced Officer Login / Panel Control */}
            <div className="hidden shrink-0 items-center md:flex">
              {activeTab === "officer" ? (
                <div
                  aria-current="page"
                  className="inline-flex items-center gap-2 rounded-full border border-[#E2E8EE] bg-[#F5F8FA] px-4 py-2 text-xs font-semibold tracking-tight text-[#102B43]"
                >
                  {authUser ? (
                    <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-[#0A6651]" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#475569]" />
                  )}
                  <span>{officerNavTab.label}</span>
                  {activeOfficerQueueCount !== null && activeOfficerQueueCount !== undefined && (
                    <span className="rounded-full bg-[#E2E8EE] px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-[#102B43]">
                      {activeOfficerQueueCount}
                    </span>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSelectTab("officer")}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#102B43] px-4 text-xs font-semibold tracking-tight text-white transition-colors duration-150 hover:bg-[#163A59] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A6651]/50 focus-visible:ring-offset-2"
                >
                  {authUser ? (
                    <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-[#DCEBF3]" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#DCEBF3]" />
                  )}
                  <span>{officerNavTab.label}</span>
                  {activeOfficerQueueCount !== null && activeOfficerQueueCount !== undefined && (
                    <span className="rounded-full bg-white/20 px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums text-white">
                      {activeOfficerQueueCount}
                    </span>
                  )}
                </button>
              )}
            </div>

            {/* Right (Mobile < md): Menu Toggle */}
            <div className="flex items-center md:hidden">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                aria-expanded={mobileMenuOpen}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#0F2942]/[0.14] bg-[#F1F5F9] text-[#0F2942] transition-colors duration-150 hover:bg-[#DCEBF3]/30"
              >
                {mobileMenuOpen ? (
                  <X className="h-4 w-4" />
                ) : (
                  <Menu className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* Compact Mobile Drawer (< md) */}
          <AnimatePresence initial={false}>
            {mobileMenuOpen && (
              <motion.nav
                key="mobile-nav-drawer"
                aria-label="Mobile Workspace Navigation"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: EASE_SMOOTH }}
                className="border-t border-[#0F2942]/[0.14] bg-white px-6 py-3 md:hidden"
              >
                <div className="flex flex-col gap-1.5">
                  {mobileNavTabs.map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onMouseEnter={() => tab.onHover?.()}
                        onClick={() => handleSelectTab(tab.id)}
                        className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-colors duration-150 ${
                          isActive
                            ? "bg-[#0F2942] text-white shadow-sm"
                            : "bg-[#F1F5F9] text-[#0F2942] hover:bg-[#DCEBF3]/25"
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          {tab.renderIcon ? (
                            tab.renderIcon({ className: "h-4 w-4 shrink-0" })
                          ) : (
                            <Icon className="h-3.5 w-3.5 shrink-0" />
                          )}
                          {tab.label}
                        </span>
                        {tab.badge !== undefined && tab.badge !== null ? (
                          <span
                            title={tab.badgeTitle || "Pending items"}
                            className={`rounded-full border px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${
                              isActive
                                ? "border-white/25 bg-white/20 text-white"
                                : "border-[#0F2942]/20 bg-white text-[#0F2942]"
                            }`}
                          >
                            {tab.badge}
                          </span>
                        ) : tab.badgeDot ? (
                          <span
                            title={tab.badgeTitle || "Pending officer reviews"}
                            className="h-2 w-2 rounded-full bg-[#DCEBF3] ring-1 ring-[#0F2942]/30"
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </motion.nav>
            )}
          </AnimatePresence>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {loadError && (
            <div className="mb-6 flex items-center justify-between rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-[#BE123C]">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={refreshAll}
                className="rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#BE123C] hover:bg-rose-100"
              >
                Retry
              </button>
            </div>
          )}

          <AnimatePresence mode="wait">
            {activeTab === "home" && (
              <motion.div
                key="tab-home"
                variants={TAB_PAGE_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                <LandingPage
                  authUser={authUser}
                  onStartComplaint={() => {
                    setInitialTrackId("");
                    handleSelectTab("citizen");
                  }}
                  onTrackTicket={(tid) => {
                    setInitialTrackId(tid);
                    handleSelectTab("citizen");
                  }}
                  onOpenOfficer={() => handleSelectTab("officer")}
                />
              </motion.div>
            )}

            {activeTab === "citizen" && (
              <motion.div
                key="tab-citizen"
                variants={TAB_PAGE_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                <CitizenPortal
                  categories={categories}
                  onSubmitted={refreshAll}
                  onOpenTrace={handleOpenTrace}
                  activeView="complaint"
                  initialTrackId={initialTrackId}
                  onClearInitialTrackId={() => setInitialTrackId("")}
                />
              </motion.div>
            )}

            {activeTab === "officer" && (
              <motion.div
                key="tab-officer"
                variants={TAB_PAGE_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                <OfficerDashboard
                  authUser={authUser}
                  health={health}
                  activeReviewCount={activeOfficerQueueCount}
                  onAuthenticated={handleAuthenticated}
                  onSignOut={handleSignOut}
                  grievances={grievances}
                  departments={departments}
                  incidents={incidents}
                  analytics={analytics}
                  workOrders={workOrders}
                  auditLogs={auditLogs}
                  categories={categories}
                  onRefresh={refreshAll}
                  onOpenTrace={handleOpenTrace}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        <footer className="w-full border-t border-[#E2E8EE] bg-white">
          <div className="mx-auto flex w-full max-w-[1440px] flex-col items-center justify-between gap-2 px-4 py-4 text-xs font-medium text-[#475569] sm:flex-row sm:px-6 lg:px-8">
            <div className="flex items-center gap-2">
              <img
                src="/nivaran-logo-icon.png"
                alt="NivaranAI"
                className="h-5 w-5 object-contain"
              />
              <span className="font-semibold text-[#0F2942]">NivaranAI</span>
              <span>· Nanded District Civic Redressal Prototype</span>
            </div>
            <span className="text-xs text-[#475569]">
              Citizen-First AI Governance
            </span>
          </div>
        </footer>

        <TraceModal trace={activeTrace} onClose={() => setActiveTrace(null)} />
      </div>
    </MotionConfig>
  );
}
