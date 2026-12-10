import React, { useCallback, useEffect, useState } from "react";
import { Bot, LayoutDashboard, Map, ShieldCheck } from "lucide-react";
import { api } from "./api";
import CitizenPortal from "./components/CitizenPortal";
import GisOperationsView from "./components/GisOperationsView";
import OfficerDashboard from "./components/OfficerDashboard";
import TraceModal from "./components/TraceModal";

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

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
                  NivaranAI
                </h1>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                  HackFusion 4.0 Prototype
                </span>
              </div>
              <p className="text-xs text-slate-500">
                5-Agent LangGraph Grievance Redressal · Langfuse Observability & Supabase pgvector
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-1.5 rounded-xl bg-slate-100 p-1">
            {[
              { id: "citizen", label: "Citizen Intake & Tracker", icon: Bot },
              {
                id: "officer",
                label: `Officer Queue (${activeOfficerQueueCount})`,
                icon: LayoutDashboard,
              },
              { id: "operations", label: "GIS, Audit & Datasets", icon: Map },
            ].map((tab) => {
              const Icon = tab.icon;
              const activeOfficerQueueCount = grievances.filter(
    (g) => !["RESOLVED", "AUTO_RESOLVED", "CLOSED"].includes((g.status || "").toUpperCase())
  ).length;

  return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                    activeTab === tab.id
                      ? "bg-white text-indigo-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {health && (
            <div className="hidden items-center gap-2 text-[11px] font-mono text-slate-500 xl:flex">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>{health.database_backend}</span>
              <span>·</span>
              <span>{health.gemini_enabled ? "Gemini 2.5" : "Offline NLP"}</span>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {loadError && (
          <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
            {loadError}
          </div>
        )}

        {activeTab === "citizen" && (
          <CitizenPortal
            categories={categories}
            onSubmitted={refreshAll}
            onOpenTrace={handleOpenTrace}
          />
        )}

        {activeTab === "officer" && (
          <OfficerDashboard
            grievances={grievances}
            departments={departments}
            incidents={incidents}
            analytics={analytics}
            onRefresh={refreshAll}
            onOpenTrace={handleOpenTrace}
          />
        )}

        {activeTab === "operations" && (
          <GisOperationsView
            analytics={analytics}
            workOrders={workOrders}
            auditLogs={auditLogs}
            categories={categories}
            departments={departments}
            onRefresh={refreshAll}
          />
        )}
      </main>

      <TraceModal trace={activeTrace} onClose={() => setActiveTrace(null)} />
    </div>
  );
}
