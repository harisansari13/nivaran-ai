import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { Bot, LayoutDashboard, Map, ShieldCheck } from "lucide-react";
import { api } from "./api";
import CitizenPortal from "./components/CitizenPortal";
import GisOperationsView from "./components/GisOperationsView";
import OfficerDashboard from "./components/OfficerDashboard";
import TraceModal from "./components/TraceModal";
import {
  CIVIC_EASE,
  DynamicIslandStatus,
  SpotlightNavbar,
} from "./components/ui/Primitives";

export default function App() {
  const [activeTab, setActiveTab] = useState("citizen");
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

  const refreshAll = useCallback(async () => {
    try {
      const [h, cats, depts, grvs, incs, wos, logs, stats] = await Promise.all([
        api.health(),
        api.getCategories(),
        api.getDepartments(),
        api.listGrievances(),
        api.listIncidents(),
        api.listWorkOrders(),
        api.listAuditLogs(),
        api.getAnalytics(),
      ]);
      setHealth(h);
      setCategories(cats.categories || []);
      setDepartments(depts.departments || []);
      setGrievances(grvs.grievances || []);
      setIncidents(incs.incidents || []);
      setWorkOrders(wos.work_orders || []);
      setAuditLogs(logs.audit_logs || []);
      setAnalytics(stats);
      setLoadError("");
    } catch (err) {
      setLoadError(
        `Backend unreachable (${err.message}). Start FastAPI at http://127.0.0.1:8000.`
      );
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const handleOpenTrace = async (grievanceId) => {
    try {
      const trace = await api.getTrace(grievanceId);
      setActiveTrace(trace);
    } catch (err) {
      setLoadError(err.message);
    }
  };

  const activeOfficerQueueCount = grievances.filter(
    (g) => !["RESOLVED", "AUTO_RESOLVED", "CLOSED"].includes((g.status || "").toUpperCase())
  ).length;

  const navTabs = [
    { id: "citizen", label: "Citizen Intake & Tracker", icon: Bot },
    {
      id: "officer",
      label: "Officer Queue",
      badge: activeOfficerQueueCount,
      icon: LayoutDashboard,
    },
    { id: "operations", label: "GIS, Audit & Datasets", icon: Map },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div className="mist-emerald-bg flex min-h-screen w-full flex-col text-slate-900">
        <header className="sticky top-0 z-30 w-full border-b border-[#CBD8D2] bg-white/95 backdrop-blur-md">
          <div className="grid w-full grid-cols-1 items-center gap-4 px-6 py-3 lg:grid-cols-[1fr_auto_1fr] lg:px-10">
            <div className="flex items-center gap-2.5 justify-self-start">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#047857] to-[#0F766E] text-white shadow-sm">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <h1 className="font-display text-base font-bold tracking-normal text-slate-900">
                NivaranAI
              </h1>
            </div>

            <div className="justify-self-center">
              <SpotlightNavbar
                tabs={navTabs}
                activeTab={activeTab}
                onSelect={setActiveTab}
              />
            </div>

            <div className="flex items-center justify-self-center lg:justify-self-end">
              <DynamicIslandStatus
                health={health}
                activeReviewCount={activeOfficerQueueCount}
              />
            </div>
          </div>
        </header>

        <main className="w-full flex-1 px-6 py-8 lg:px-10">
          {loadError && (
            <div className="mb-6 flex items-center justify-between rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-900">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={refreshAll}
                className="rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-800 hover:bg-rose-100"
              >
                Retry
              </button>
            </div>
          )}

          <AnimatePresence mode="wait">
            {activeTab === "citizen" && (
              <motion.div
                key="tab-citizen"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: CIVIC_EASE }}
              >
                <CitizenPortal
                  categories={categories}
                  onSubmitted={refreshAll}
                  onOpenTrace={handleOpenTrace}
                />
              </motion.div>
            )}

            {activeTab === "officer" && (
              <motion.div
                key="tab-officer"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: CIVIC_EASE }}
              >
                <OfficerDashboard
                  grievances={grievances}
                  departments={departments}
                  incidents={incidents}
                  analytics={analytics}
                  onRefresh={refreshAll}
                  onOpenTrace={handleOpenTrace}
                />
              </motion.div>
            )}

            {activeTab === "operations" && (
              <motion.div
                key="tab-operations"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: CIVIC_EASE }}
              >
                <GisOperationsView
                  analytics={analytics}
                  workOrders={workOrders}
                  auditLogs={auditLogs}
                  categories={categories}
                  departments={departments}
                  onRefresh={refreshAll}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        <footer className="w-full border-t border-[#CBD8D2] bg-white/80">
          <div className="flex w-full items-center justify-between px-6 py-4 text-xs font-medium text-slate-600 lg:px-10">
            <span>NivaranAI · Nanded District</span>
          </div>
        </footer>

        <TraceModal trace={activeTrace} onClose={() => setActiveTrace(null)} />
      </div>
    </MotionConfig>
  );
}
