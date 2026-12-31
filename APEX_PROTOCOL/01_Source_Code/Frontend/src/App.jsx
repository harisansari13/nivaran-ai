import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { Home, LayoutDashboard, Lock, Menu, Send, X } from "lucide-react";
import {
  API_BASE_URL,
  api,
  clearAuthSession,
  getAuthToken,
  getStoredUser,
  onUnauthorized,
} from "./api";
import CitizenPortal from "./components/CitizenPortal";
import EntranceReveal from "./components/EntranceReveal";
import { FolderIcon } from "./components/FolderIcon";
import LandingPage from "./components/LandingPage";
import OfficerDashboard from "./components/OfficerDashboard";
import TraceModal from "./components/TraceModal";
import { SpotlightNavbar } from "./components/ui/Primitives";
import { TAB_PAGE_VARIANTS } from "./lib/motion";

export default function App() {
  const [activeTab, setActiveTab] = useState("home");
  const [showEntrance, setShowEntrance] = useState(true);
  const handleEntranceComplete = useCallback(() => setShowEntrance(false), []);
  const [initialTrackId, setInitialTrackId] = useState("");
  const [folderAnimKey, setFolderAnimKey] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [navScrolled, setNavScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setNavScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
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
    { id: "home", label: "Home", icon: Home },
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
    badgeTitle: authUser ? "Pending officer reviews" : "Officer sign-in required",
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
      {showEntrance && <EntranceReveal onComplete={handleEntranceComplete} />}
      <div className="civic-canvas-bg flex min-h-screen w-full flex-col text-slate-100">
        {/* Fixed Top Header — Open 3-Col Grid at scrollY=0, Compact Floating Capsule on Scroll */}
        <header className="fixed left-0 right-0 top-0 z-50 transition-all duration-300 ease-out">
          <div
            className={`mx-auto transition-all duration-300 ease-out ${
              navScrolled
                ? "mt-3 flex w-fit max-w-4xl items-center gap-3 rounded-full border border-white/12 bg-[#0B0C1C]/85 px-3 py-2 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl"
                : "flex h-16 w-full max-w-7xl items-center justify-between border-b border-white/[0.06] bg-[#060611]/70 px-4 backdrop-blur-md sm:px-6 md:grid md:grid-cols-[1fr_auto_1fr]"
            }`}
          >
            {/* Left: Brand */}
            <button
              type="button"
              onClick={() => handleSelectTab("home")}
              className="flex shrink-0 items-center gap-2.5 justify-self-start whitespace-nowrap text-left transition-opacity hover:opacity-90"
            >
              <img
                src="/nivaran-logo-icon.png"
                alt="NivaranAI logo"
                className="h-8 w-8 shrink-0 rounded-lg object-contain"
              />
              <div className="leading-tight">
                <h1 className="font-display text-base font-extrabold tracking-tight text-white">
                  Nivaran<span className="cosmic-gradient-text">AI</span>
                </h1>
                {!navScrolled && (
                  <p className="hidden text-xs font-medium text-slate-400 sm:block">
                    Nanded District
                  </p>
                )}
              </div>
            </button>

            {/* Center (Desktop >= md): Dead-center pill nav */}
            <div className="hidden items-center justify-self-center md:flex">
              <SpotlightNavbar
                tabs={citizenNavTabs}
                activeTab={activeTab}
                onSelect={handleSelectTab}
                borderless={navScrolled}
              />
            </div>

            {/* Right (Desktop >= md): Officer Panel + Glowing Gradient File Complaint CTA */}
            <div className="hidden shrink-0 items-center gap-3 justify-self-end md:flex">
              <button
                type="button"
                aria-current={activeTab === "officer" ? "page" : undefined}
                onClick={() => handleSelectTab("officer")}
                className={`inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition-colors duration-150 ${
                  activeTab === "officer"
                    ? "border-purple-400/45 bg-violet-500/15 text-violet-200"
                    : "border-white/10 bg-white/[0.05] text-slate-200 hover:border-white/25 hover:bg-white/[0.1] hover:text-white"
                }`}
              >
                {authUser ? (
                  <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                ) : (
                  <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                )}
                <span>{officerNavTab.label}</span>
                {activeOfficerQueueCount !== null && activeOfficerQueueCount !== undefined && (
                  <span className="rounded-full bg-white/15 px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums text-white">
                    {activeOfficerQueueCount}
                  </span>
                )}
              </button>

              {activeTab !== "citizen" && (
                <button
                  type="button"
                  onClick={() => {
                    setInitialTrackId("");
                    handleSelectTab("citizen");
                  }}
                  className="cosmic-gradient-btn inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-xs font-semibold transition-all duration-150"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>File Complaint</span>
                </button>
              )}
            </div>

            {/* Mobile Menu Toggle */}
            <div className="flex items-center md:hidden">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                aria-expanded={mobileMenuOpen}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-slate-100 transition-colors hover:bg-white/[0.12]"
              >
                {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Mobile Drawer */}
          <AnimatePresence initial={false}>
            {mobileMenuOpen && (
              <motion.nav
                key="mobile-nav-drawer"
                aria-label="Mobile Workspace Navigation"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
                className="mx-auto mt-2 max-w-[1280px] rounded-2xl border border-white/10 bg-[#0B0C1C]/95 p-3 shadow-2xl backdrop-blur-xl md:hidden"
              >
                <div className="flex flex-col gap-1.5">
                  {mobileNavTabs.map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => handleSelectTab(tab.id)}
                        className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                          isActive
                            ? "cosmic-gradient-btn text-white"
                            : "bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]"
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
                          <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-white">
                            {tab.badge}
                          </span>
                        ) : tab.badgeDot ? (
                          <span className="h-2 w-2 rounded-full bg-violet-400" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </motion.nav>
            )}
          </AnimatePresence>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-6 pt-24 sm:px-6 lg:px-8 lg:pb-8">
          {loadError && (
            <div className="mb-6 flex items-center justify-between rounded-xl border border-rose-500/35 bg-rose-500/15 px-4 py-3 text-xs font-semibold text-rose-200">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={refreshAll}
                className="rounded-md border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-500/30"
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

        <footer className="w-full border-t border-white/[0.08] bg-[#060611]/90">
          <div className="mx-auto flex w-full max-w-[1440px] flex-col items-center justify-between gap-2 px-4 py-5 text-xs font-medium text-slate-400 sm:flex-row sm:px-6 lg:px-8">
            <div className="flex items-center gap-2">
              <img
                src="/nivaran-logo-icon.png"
                alt="NivaranAI"
                className="h-5 w-5 rounded object-contain"
              />
              <span className="font-semibold text-white">NivaranAI</span>
              <span>· Nanded District Civic Redressal Prototype</span>
            </div>
            <span className="text-xs text-slate-400">
              Citizen-First AI Governance
            </span>
          </div>
        </footer>

        <TraceModal trace={activeTrace} onClose={() => setActiveTrace(null)} />
      </div>
    </MotionConfig>
  );
}
