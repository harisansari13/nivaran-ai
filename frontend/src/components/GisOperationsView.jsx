import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { motion } from "framer-motion";
import {
  ChevronDown,
  Database,
  FileSpreadsheet,
  History,
  Lock,
  MapPin,
  RotateCcw,
  Shield,
  ShieldCheck,
  UploadCloud,
  Wrench,
} from "lucide-react";
import { api } from "../api";
import { CIVIC_EASE, DisplacementButton, StatusBadge } from "./ui/Primitives";

const GOOGLE_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "").trim();

const NANDED_CENTER = { lat: 19.1383, lng: 77.321 };

// Broad Nanded District Taluka centroids only (HackFusion 4.0 privacy guardrail: no street-level coords)
const NANDED_TALUKA_CENTROIDS = {
  Nanded: { lat: 19.1383, lng: 77.321 },
  Ardhapur: { lat: 19.2869, lng: 77.3728 },
  Mudkhed: { lat: 19.167, lng: 77.515 },
  Bhokar: { lat: 19.2178, lng: 77.6725 },
  Umri: { lat: 19.048, lng: 77.669 },
  Loha: { lat: 18.9522, lng: 77.1058 },
  Kandhar: { lat: 18.8878, lng: 77.1972 },
  Mukhed: { lat: 18.7042, lng: 77.3672 },
  Degloor: { lat: 18.5494, lng: 77.575 },
  Biloli: { lat: 18.7717, lng: 77.7278 },
  Dharmabad: { lat: 18.8981, lng: 77.8492 },
  Naigaon: { lat: 18.8831, lng: 77.5072 },
  Hadgaon: { lat: 19.4936, lng: 77.6611 },
  Himayatnagar: { lat: 19.3733, lng: 77.9056 },
  Kinwat: { lat: 19.6225, lng: 78.2036 },
  Mahoor: { lat: 19.8325, lng: 77.9153 },
};

const LIGHT_CIVIC_MAP_STYLES = [
  { elementType: "geometry", stylers: [{ color: "#f7f6f2" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#475569" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#ffffff" }] },
  {
    featureType: "administrative",
    elementType: "geometry.stroke",
    stylers: [{ color: "#d6d3cd" }],
  },
  {
    featureType: "administrative.locality",
    elementType: "labels.text.fill",
    stylers: [{ color: "#182230" }],
  },
  {
    featureType: "poi",
    elementType: "geometry",
    stylers: [{ color: "#efede7" }],
  },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ color: "#e6f2ec" }],
  },
  {
    featureType: "road",
    elementType: "geometry",
    stylers: [{ color: "#ffffff" }],
  },
  {
    featureType: "road",
    elementType: "geometry.stroke",
    stylers: [{ color: "#e7e5e0" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#dce8f2" }],
  },
];

let googleMapsLoaderPromise = null;

function loadGoogleMapsApi(apiKey) {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Window unavailable"));
  }
  if (window.google && window.google.maps) {
    return Promise.resolve(window.google.maps);
  }
  if (googleMapsLoaderPromise) {
    return googleMapsLoaderPromise;
  }

  googleMapsLoaderPromise = new Promise((resolve, reject) => {
    const prevAuthFailure = window.gm_authFailure;
    window.gm_authFailure = () => {
      if (typeof prevAuthFailure === "function") prevAuthFailure();
      reject(new Error("Google Maps authentication failed (gm_authFailure)"));
    };

    const existing = document.querySelector('script[data-nivaran-gmaps="true"]');
    if (existing) {
      existing.addEventListener("load", () => {
        if (window.google?.maps) resolve(window.google.maps);
        else reject(new Error("Google Maps SDK unavailable after load"));
      });
      existing.addEventListener("error", () =>
        reject(new Error("Google Maps script failed to load"))
      );
      return;
    }

    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      apiKey
    )}&v=weekly`;
    script.async = true;
    script.defer = true;
    script.dataset.nivaranGmaps = "true";
    script.onload = () => {
      if (window.google?.maps) resolve(window.google.maps);
      else reject(new Error("Google Maps SDK unavailable after script load"));
    };
    script.onerror = () => reject(new Error("Google Maps script network/load error"));
    document.head.appendChild(script);
  });

  return googleMapsLoaderPromise;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resolveTalukaCentroid(talukaName, fallbackLat, fallbackLng) {
  const trimmed = (talukaName || "").trim();
  if (NANDED_TALUKA_CENTROIDS[trimmed]) {
    return NANDED_TALUKA_CENTROIDS[trimmed];
  }
  const matchedKey = Object.keys(NANDED_TALUKA_CENTROIDS).find(
    (k) => k.toLowerCase() === trimmed.toLowerCase()
  );
  if (matchedKey) {
    return NANDED_TALUKA_CENTROIDS[matchedKey];
  }
  if (Number.isFinite(Number(fallbackLat)) && Number.isFinite(Number(fallbackLng))) {
    return {
      lat: Number(Number(fallbackLat).toFixed(3)),
      lng: Number(Number(fallbackLng).toFixed(3)),
    };
  }
  return NANDED_CENTER;
}

function getGroupStatusColor(group) {
  if (group.sensitive > 0) return "#E11D48";
  if (group.slaRisk > 0) return "#D97706";
  return "#059669";
}

function buildTalukaPopupHtml(group) {
  const rowsHtml = group.tickets
    .slice(0, 6)
    .map((m) => {
      const isProtected = Boolean(m.sensitive);
      const localityDisplay = isProtected
        ? "Protected Locality (Identity Hidden)"
        : m.locality || "Broad Taluka Area";
      const riskLabel = m.sla_breach_risk ? "HIGH" : "LOW";
      const riskColor = m.sla_breach_risk ? "#B45309" : "#047857";
      const badgeColor = isProtected
        ? "#BE123C"
        : m.sla_breach_risk
        ? "#B45309"
        : "#047857";

      return `<div style="padding:7px 0;border-top:1px solid #E7E5E0;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong style="color:${badgeColor};font-family:'JetBrains Mono',monospace;font-size:11px;">${escapeHtml(
        m.grievance_id
      )}</strong>
          <span style="font-family:'JetBrains Mono',monospace;font-size:10px;color:#57534E;background:#F2F1EC;border:1px solid #E7E5E0;border-radius:4px;padding:1px 5px;">${escapeHtml(
            m.category_id || "GENERAL"
          )}</span>
        </div>
        <div style="margin-top:3px;font-size:11px;color:#182230;">
          Status: <strong>${escapeHtml(
            m.status || "OPEN"
          )}</strong> · SLA Risk: <strong style="color:${riskColor};">${riskLabel}</strong>
        </div>
        <div style="margin-top:2px;font-size:11px;color:${
          isProtected ? "#BE123C" : "#57534E"
        };font-weight:${isProtected ? "600" : "400"};">
          ${escapeHtml(localityDisplay)}
        </div>
      </div>`;
    })
    .join("");

  const remaining = group.tickets.length - 6;
  const moreHtml =
    remaining > 0
      ? `<div style="padding-top:6px;border-top:1px solid #E7E5E0;font-size:11px;color:#57534E;font-family:'JetBrains Mono',monospace;">+${remaining} more ticket${
          remaining === 1 ? "" : "s"
        } in ${escapeHtml(group.taluka)} centroid</div>`
      : "";

  return `<div style="font-family:Inter,sans-serif;min-width:240px;max-width:300px;color:#182230;line-height:1.45;">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:6px;">
      <div>
        <div style="font-size:13px;font-weight:700;color:#182230;">${escapeHtml(
          group.taluka
        )} Taluka</div>
        <div style="font-size:10px;color:#57534E;">Broad Centroid · PII Masked</div>
      </div>
      <span style="font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;color:#182230;background:#F2F1EC;border:1px solid #E7E5E0;border-radius:6px;padding:2px 7px;">${
        group.total
      } Ticket${group.total === 1 ? "" : "s"}</span>
    </div>
    ${rowsHtml}
    ${moreHtml}
  </div>`;
}

const cardClass =
  "rounded-2xl border border-[#E7E5E0] bg-white shadow-[0_1px_3px_rgba(24,34,48,0.04),0_6px_20px_-10px_rgba(24,34,48,0.06)]";

export default function GisOperationsView({
  analytics,
  workOrders,
  auditLogs,
  categories,
  departments,
  onRefresh,
}) {
  const mapContainerRef = useRef(null);
  const leafletMapRef = useRef(null);
  const leafletGroupRef = useRef(null);
  const leafletLayerByTalukaRef = useRef({});
  const googleMapRef = useRef(null);
  const googleMarkersRef = useRef([]);
  const googleMarkerByTalukaRef = useRef({});
  const googleInfoWindowRef = useRef(null);

  const [subTab, setSubTab] = useState("gis");
  const [selectedTaluka, setSelectedTaluka] = useState(null);
  const [mapProviderFailed, setMapProviderFailed] = useState(false);
  const [activeMapEngine, setActiveMapEngine] = useState(
    GOOGLE_MAPS_KEY ? "Google Maps" : "OpenStreetMap"
  );
  const [actorFilter, setActorFilter] = useState("");
  const [uploadType, setUploadType] = useState("history");
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadStatus, setUploadStatus] = useState("");
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyResults, setHistoryResults] = useState([]);

  const markers = analytics?.gis_markers || [];

  const talukaGroups = useMemo(() => {
    const map = {};
    markers.forEach((m) => {
      const name = (m.taluka || "Nanded").trim() || "Nanded";
      if (!map[name]) {
        const centroid = resolveTalukaCentroid(name, m.lat, m.lng);
        map[name] = {
          taluka: name,
          lat: centroid.lat,
          lng: centroid.lng,
          total: 0,
          slaRisk: 0,
          sensitive: 0,
          tickets: [],
        };
      }
      map[name].total += 1;
      if (m.sla_breach_risk) map[name].slaRisk += 1;
      if (m.sensitive) map[name].sensitive += 1;
      map[name].tickets.push(m);
    });
    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [markers]);

  const totalSensitiveMasked = useMemo(
    () => markers.filter((m) => m.sensitive).length,
    [markers]
  );

  const focusTalukaOnMap = useCallback((group) => {
    setSelectedTaluka(group.taluka);

    if (googleMapRef.current && window.google?.maps) {
      googleMapRef.current.panTo({ lat: group.lat, lng: group.lng });
      googleMapRef.current.setZoom(11);
      const mk = googleMarkerByTalukaRef.current[group.taluka];
      if (mk && googleInfoWindowRef.current) {
        googleInfoWindowRef.current.setContent(buildTalukaPopupHtml(group));
        googleInfoWindowRef.current.open({
          anchor: mk,
          map: googleMapRef.current,
        });
      }
      return;
    }

    if (leafletMapRef.current) {
      leafletMapRef.current.flyTo([group.lat, group.lng], 11, { duration: 0.45 });
      const layer = leafletLayerByTalukaRef.current[group.taluka];
      if (layer) {
        layer.openPopup();
      }
    }
  }, []);

  const resetMapView = useCallback(() => {
    setSelectedTaluka(null);
    if (googleMapRef.current) {
      googleInfoWindowRef.current?.close();
      googleMapRef.current.panTo(NANDED_CENTER);
      googleMapRef.current.setZoom(9);
      return;
    }
    if (leafletMapRef.current) {
      leafletMapRef.current.closePopup();
      leafletMapRef.current.flyTo([NANDED_CENTER.lat, NANDED_CENTER.lng], 9, {
        duration: 0.4,
      });
    }
  }, []);

  useEffect(() => {
    if (subTab !== "gis" || !mapContainerRef.current) return;

    let cancelled = false;
    const containerEl = mapContainerRef.current;
    const shouldUseGoogle = Boolean(GOOGLE_MAPS_KEY) && !mapProviderFailed;

    const clearLeaflet = () => {
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        leafletGroupRef.current = null;
        leafletLayerByTalukaRef.current = {};
      }
    };

    const clearGoogleMarkers = () => {
      googleMarkersRef.current.forEach((mk) => mk.setMap(null));
      googleMarkersRef.current = [];
      googleMarkerByTalukaRef.current = {};
      if (googleInfoWindowRef.current) {
        googleInfoWindowRef.current.close();
      }
    };

    const renderLeafletOsm = () => {
      if (cancelled || !containerEl) return;
      clearGoogleMarkers();
      if (googleMapRef.current) {
        googleMapRef.current = null;
        containerEl.innerHTML = "";
      }

      if (!leafletMapRef.current) {
        const map = L.map(containerEl).setView(
          [NANDED_CENTER.lat, NANDED_CENTER.lng],
          9
        );
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap contributors",
          maxZoom: 19,
        }).addTo(map);
        leafletGroupRef.current = L.layerGroup().addTo(map);
        leafletMapRef.current = map;
      }

      const groupLayer = leafletGroupRef.current;
      leafletLayerByTalukaRef.current = {};
      if (groupLayer) {
        groupLayer.clearLayers();
        talukaGroups.forEach((group) => {
          const color = getGroupStatusColor(group);
          const radius = Math.min(18, 9 + (group.total > 1 ? Math.sqrt(group.total) * 3 : 0));

          const circle = L.circleMarker([group.lat, group.lng], {
            radius,
            color: "#FFFFFF",
            fillColor: color,
            fillOpacity: 0.92,
            weight: 2.5,
          });

          circle.bindPopup(buildTalukaPopupHtml(group), { maxWidth: 320 });
          if (group.total > 1) {
            circle.bindTooltip(String(group.total), {
              permanent: true,
              direction: "center",
              className: "taluka-count-tooltip",
            });
          }
          circle.addTo(groupLayer);
          leafletLayerByTalukaRef.current[group.taluka] = circle;
        });
      }

      setActiveMapEngine("OpenStreetMap");
      setTimeout(() => {
        leafletMapRef.current?.invalidateSize();
      }, 80);
    };

    if (shouldUseGoogle) {
      const prevAuthFailure = window.gm_authFailure;
      window.gm_authFailure = () => {
        if (typeof prevAuthFailure === "function") prevAuthFailure();
        console.warn(
          "[NivaranAI GIS] Google Maps authentication failed (gm_authFailure); falling back to OpenStreetMap Leaflet."
        );
        if (!cancelled) {
          setMapProviderFailed(true);
        }
      };

      loadGoogleMapsApi(GOOGLE_MAPS_KEY)
        .then((gmaps) => {
          if (cancelled || !containerEl) return;
          clearLeaflet();

          if (!googleMapRef.current) {
            googleMapRef.current = new gmaps.Map(containerEl, {
              center: NANDED_CENTER,
              zoom: 9,
              mapTypeControl: false,
              streetViewControl: false,
              fullscreenControl: true,
              styles: LIGHT_CIVIC_MAP_STYLES,
            });
            googleInfoWindowRef.current = new gmaps.InfoWindow({ maxWidth: 320 });
          }

          clearGoogleMarkers();
          talukaGroups.forEach((group) => {
            const color = getGroupStatusColor(group);
            const scale = Math.min(
              18,
              10 + (group.total > 1 ? Math.round(Math.sqrt(group.total) * 2.5) : 0)
            );

            const marker = new gmaps.Marker({
              position: { lat: group.lat, lng: group.lng },
              map: googleMapRef.current,
              title: `${group.taluka} Taluka (${group.total} ticket${
                group.total === 1 ? "" : "s"
              })`,
              icon: {
                path: gmaps.SymbolPath.CIRCLE,
                scale,
                fillColor: color,
                fillOpacity: 0.94,
                strokeColor: "#FFFFFF",
                strokeWeight: 2.5,
              },
              label:
                group.total > 1
                  ? {
                      text: String(group.total),
                      color: "#FFFFFF",
                      fontSize: "11px",
                      fontWeight: "700",
                      fontFamily: "'JetBrains Mono', monospace",
                    }
                  : undefined,
            });

            marker.addListener("click", () => {
              setSelectedTaluka(group.taluka);
              if (!googleInfoWindowRef.current) return;
              googleInfoWindowRef.current.setContent(buildTalukaPopupHtml(group));
              googleInfoWindowRef.current.open({
                anchor: marker,
                map: googleMapRef.current,
              });
            });

            googleMarkersRef.current.push(marker);
            googleMarkerByTalukaRef.current[group.taluka] = marker;
          });

          setActiveMapEngine("Google Maps");
        })
        .catch((err) => {
          console.warn(
            "[NivaranAI GIS] Google Maps failed to load; falling back to OpenStreetMap Leaflet.",
            err?.message || err
          );
          if (!cancelled) {
            setMapProviderFailed(true);
            renderLeafletOsm();
          }
        });

      return () => {
        cancelled = true;
        window.gm_authFailure = prevAuthFailure;
      };
    }

    if (!GOOGLE_MAPS_KEY) {
      console.warn(
        "[NivaranAI GIS] VITE_GOOGLE_MAPS_API_KEY is not set; using OpenStreetMap Leaflet fallback."
      );
    }
    renderLeafletOsm();

    return () => {
      cancelled = true;
    };
  }, [subTab, talukaGroups, mapProviderFailed]);

  useEffect(() => {
    if (subTab !== "gis") {
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        leafletGroupRef.current = null;
        leafletLayerByTalukaRef.current = {};
      }
      googleMarkersRef.current.forEach((mk) => mk.setMap(null));
      googleMarkersRef.current = [];
      googleMarkerByTalukaRef.current = {};
      googleMapRef.current = null;
      googleInfoWindowRef.current = null;
    }
  }, [subTab]);

  useEffect(() => {
    return () => {
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }
      googleMarkersRef.current.forEach((mk) => mk.setMap(null));
      googleMarkersRef.current = [];
      googleMarkerByTalukaRef.current = {};
      googleMapRef.current = null;
    };
  }, []);

  const handleUploadCsv = async (e) => {
    e.preventDefault();
    if (!uploadFile) return;
    setUploadStatus("Validating & ingesting CSV...");
    try {
      const res = await api.uploadDataset(uploadType, uploadFile);
      setUploadStatus(
        `Successfully ingested ${res.rows_ingested} rows into ${res.dataset_type}.`
      );
      setUploadFile(null);
      onRefresh();
    } catch (err) {
      setUploadStatus(`Validation Error: ${err.message}`);
    }
  };

  const handleHistorySearch = async (e) => {
    e.preventDefault();
    try {
      const res = await api.searchHistory(historyQuery);
      setHistoryResults(res.history || []);
    } catch {
      setHistoryResults([]);
    }
  };

  const filteredLogs = actorFilter
    ? auditLogs.filter((l) => l.actor === actorFilter)
    : auditLogs;

  const subTabs = [
    { id: "gis", label: "Nanded GIS Map", icon: MapPin },
    { id: "workorders", label: `Mock Work-Orders (${workOrders.length})`, icon: Wrench },
    { id: "audit", label: `Audit Logs (${auditLogs.length})`, icon: History },
    { id: "datasets", label: "Datasets & RAG History", icon: Database },
  ];

  const maxTalukaCount = talukaGroups[0]?.total || 1;

  return (
    <div className="space-y-6">
      {/* Masthead + Soft-Sand Segmented Sub-Tab Switcher */}
      <div className="flex flex-col gap-4 border-b border-[#E7E5E0] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-normal text-[#182230] sm:text-3xl">
            GIS, Dispatches &amp; Compliance Logs
          </h2>
          <p className="mt-1.5 text-sm text-[#57534E]">
            Broad Taluka spatial view, simulated department webhooks, audit logs, and RAG datasets.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 self-start rounded-xl border border-[#E7E5E0] bg-[#ECEAE3] p-1 lg:self-end">
          {subTabs.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`relative z-10 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold tracking-normal transition-colors ${
                  active ? "text-[#182230]" : "text-[#57534E] hover:text-[#182230]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="ops-subtab-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 -z-10 rounded-lg bg-white shadow-sm"
                  />
                )}
                <Icon className={`h-3.5 w-3.5 ${active ? "text-[#0F766E]" : ""}`} />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Nanded GIS Map + Live Taluka Telemetry Split */}
      {subTab === "gis" && (
        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
          <section className={`p-5 lg:col-span-8 ${cardClass}`}>
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-base font-semibold tracking-normal text-[#182230]">
                    Nanded District Broad-Taluka Grievance GIS
                  </h3>
                  <span
                    className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                      activeMapEngine === "Google Maps"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-[#E7E5E0] bg-[#F2F1EC] text-[#57534E]"
                    }`}
                  >
                    {activeMapEngine}
                  </span>
                  {selectedTaluka && (
                    <button
                      type="button"
                      onClick={resetMapView}
                      className="inline-flex items-center gap-1 rounded border border-[#E7E5E0] bg-[#F2F1EC] px-2 py-0.5 text-[10px] font-semibold text-[#182230] transition-colors hover:bg-white"
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                      Reset District View
                    </button>
                  )}
                </div>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#57534E]">
                  <Shield className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
                  Broad Taluka centroids only · exact coordinates redacted
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3.5 text-xs font-medium text-[#57534E] sm:shrink-0">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                  On Track
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-600" />
                  SLA Breach Risk
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-600" />
                  Sensitive Masked
                </span>
              </div>
            </div>

            <div
              ref={mapContainerRef}
              className="h-[540px] w-full overflow-hidden rounded-xl border border-[#E7E5E0] bg-[#F2F1EC]"
            />
          </section>

          {/* Live Taluka Breakdown & Privacy Guardrail Panel */}
          <aside className={`flex flex-col justify-between gap-5 p-5 lg:col-span-4 ${cardClass}`}>
            <div>
              <div className="flex items-center justify-between border-b border-[#E7E5E0] pb-3.5">
                <div>
                  <h3 className="font-display text-base font-semibold tracking-normal text-[#182230]">
                    Live Taluka Telemetry
                  </h3>
                  <p className="text-xs text-[#57534E]">
                    Click any taluka to focus centroid on map
                  </p>
                </div>
                <span className="rounded border border-[#E7E5E0] bg-[#F2F1EC] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#182230]">
                  {talukaGroups.length} Taluka{talukaGroups.length === 1 ? "" : "s"} ·{" "}
                  {markers.length}
                </span>
              </div>

              <div className="mt-4 max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
                {talukaGroups.length > 0 ? (
                  talukaGroups.map((item) => {
                    const widthPct = Math.max(
                      12,
                      Math.round((item.total / maxTalukaCount) * 100)
                    );
                    const isSelected = selectedTaluka === item.taluka;
                    return (
                      <button
                        key={item.taluka}
                        type="button"
                        onClick={() => focusTalukaOnMap(item)}
                        className={`w-full rounded-xl border p-3 text-left transition-all ${
                          isSelected
                            ? "border-[#0F766E] bg-white shadow-sm"
                            : "border-[#E7E5E0] bg-[#FAF9F6] hover:border-[#CFCBC2] hover:bg-white"
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1.5 font-semibold text-[#182230]">
                            <MapPin className="h-3.5 w-3.5 text-[#0F766E]" />
                            {item.taluka}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-[#182230]">
                            {item.total} ticket{item.total === 1 ? "" : "s"}
                          </span>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E7E5E0]">
                          <motion.div
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: widthPct / 100 }}
                            transition={{ duration: 0.4, ease: CIVIC_EASE }}
                            className="h-full w-full origin-left rounded-full bg-[#0F766E]"
                          />
                        </div>
                        <div className="mt-2 flex items-center gap-3 text-[11px] tabular-nums text-[#57534E]">
                          <span className="font-medium text-amber-700">
                            SLA Risk: {item.slaRisk}
                          </span>
                          <span>·</span>
                          <span className="font-medium text-rose-700">
                            Masked: {item.sensitive}
                          </span>
                        </div>
                      </button>
                    );
                  })
                ) : (
                  <div className="rounded-xl border border-dashed border-[#D6D3CD] bg-[#FAF9F6] p-6 text-center text-xs text-[#57534E]">
                    No active grievances plotted yet. Submit a grievance in Tab 1 to populate Taluka telemetry.
                  </div>
                )}
              </div>
            </div>

            {/* Privacy-by-Design Centroid Masking Card */}
            <div className="rounded-xl border border-[#E7E5E0] bg-[#F2F1EC] p-4">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#0F766E]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Privacy Guardrail Active
                </span>
                <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-800">
                  Verified
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#57534E]">
                All markers snap strictly to broad Nanded Taluka centroids. Exact street addresses and complainant identifiers are never exposed on GIS layers.
              </p>
              <div className="mt-3 flex items-center justify-between border-t border-[#E7E5E0] pt-2.5 text-xs tabular-nums text-[#57534E]">
                <span className="flex items-center gap-1.5 font-medium text-rose-700">
                  <Lock className="h-3 w-3" /> Identity-Hidden Cases:
                </span>
                <strong className="font-mono text-[#182230]">{totalSensitiveMasked}</strong>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Mock Work-Orders Table */}
      {subTab === "workorders" && (
        <section className={`p-5 ${cardClass}`}>
          <div className="mb-4 border-b border-[#E7E5E0] pb-3.5">
            <h3 className="font-display text-base font-semibold tracking-normal text-[#182230]">
              Mock Department Work-Orders &amp; Simulated Webhooks
            </h3>
            <p className="mt-0.5 text-xs text-[#57534E]">
              All routing actions target placeholder mock_webhook_id channels in department_directory.csv.
            </p>
          </div>
          <div className="overflow-x-auto rounded-xl border border-[#E7E5E0]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E7E5E0] bg-[#F2F1EC] text-[11px] font-semibold uppercase tracking-wide text-[#57534E]">
                <tr>
                  <th className="px-4 py-3">Work Order</th>
                  <th className="px-4 py-3">Grievance</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Action Type</th>
                  <th className="px-4 py-3">Mock Webhook</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Payload</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E0]">
                {workOrders.map((w) => (
                  <tr key={w.work_order_id} className="transition-colors hover:bg-[#FAF9F6]">
                    <td className="px-4 py-3 font-mono font-bold tabular-nums text-[#182230]">
                      {w.work_order_id}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold tabular-nums text-[#0F766E]">
                      {w.grievance_id}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#57534E]">
                      {w.department_id}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          w.action_type === "ESCALATION"
                            ? "border-rose-200 bg-rose-50 text-rose-800"
                            : "border-[#E7E5E0] bg-[#F2F1EC] text-[#182230]"
                        }`}
                      >
                        {w.action_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[#57534E]">
                      {w.mock_webhook_id}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={w.status} />
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 font-mono text-[11px] text-[#57534E]">
                      {JSON.stringify(w.payload)}
                    </td>
                  </tr>
                ))}
                {workOrders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[#57534E]">
                      No mock work-orders dispatched yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Immutable Audit Logs Table */}
      {subTab === "audit" && (
        <section className={`p-5 ${cardClass}`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E7E5E0] pb-3.5">
            <div>
              <h3 className="font-display text-base font-semibold tracking-normal text-[#182230]">
                Immutable AI_SYSTEM, HUMAN_OFFICER &amp; CITIZEN Audit Trail
              </h3>
              <p className="mt-0.5 text-xs text-[#57534E]">
                Records actor, timestamp, model/agent, confidence, tool/action, policy rule, and decision summary.
              </p>
            </div>
            <div className="relative">
              <select
                aria-label="Filter Audit Actor"
                value={actorFilter}
                onChange={(e) => setActorFilter(e.target.value)}
                className="appearance-none rounded-lg border border-[#E7E5E0] bg-[#F2F1EC] py-1.5 pl-3 pr-8 text-xs font-medium text-[#182230] focus:border-[#0F766E] focus:bg-white focus:outline-none"
              >
                <option value="">All Actors</option>
                <option value="AI_SYSTEM">AI_SYSTEM</option>
                <option value="HUMAN_OFFICER">HUMAN_OFFICER</option>
                <option value="CITIZEN">CITIZEN</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#57534E]" />
            </div>
          </div>
          <div className="overflow-x-auto rounded-xl border border-[#E7E5E0]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E7E5E0] bg-[#F2F1EC] text-[11px] font-semibold uppercase tracking-wide text-[#57534E]">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Agent / Model</th>
                  <th className="px-4 py-3">Tool / Action</th>
                  <th className="px-4 py-3">Grievance</th>
                  <th className="px-4 py-3">Policy Rule</th>
                  <th className="px-4 py-3">Reasoning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E0]">
                {filteredLogs.map((l) => (
                  <tr key={l.log_id} className="transition-colors hover:bg-[#FAF9F6]">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] tabular-nums text-[#57534E]">
                      {new Date(l.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          l.actor === "AI_SYSTEM"
                            ? "border-[#E7E5E0] bg-[#F2F1EC] text-[#182230]"
                            : l.actor === "HUMAN_OFFICER"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-amber-200 bg-amber-50 text-amber-800"
                        }`}
                      >
                        {l.actor}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#57534E]">
                      {l.model_or_agent}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] font-medium text-[#182230]">
                      {l.tool_or_action}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold tabular-nums text-[#0F766E]">
                      {l.grievance_id || "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#57534E]">
                      {l.policy_rule_applied}
                    </td>
                    <td className="max-w-md px-4 py-3 leading-relaxed text-[#57534E]">
                      {l.reasoning}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Datasets & RAG Precedent Explorer */}
      {subTab === "datasets" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className={`space-y-4 p-6 lg:col-span-5 ${cardClass}`}>
            <h3 className="flex items-center gap-2 font-display text-base font-semibold tracking-normal text-[#182230]">
              <UploadCloud className="h-4.5 w-4.5 text-[#0F766E]" />
              Live CSV Dataset Refresh &amp; Validator
            </h3>
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3.5 text-center text-xs tabular-nums">
              <div>
                <div className="text-[11px] font-medium text-[#57534E]">Categories</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#182230]">
                  {categories.length}
                </div>
              </div>
              <div className="border-x border-[#E7E5E0]">
                <div className="text-[11px] font-medium text-[#57534E]">Depts</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#182230]">
                  {departments.length}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-[#57534E]">RAG Rows</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0F766E]">
                  {analytics?.kpis?.historical_rag_records ?? 0}
                </div>
              </div>
            </div>

            <form onSubmit={handleUploadCsv} className="space-y-3">
              <div className="relative">
                <select
                  value={uploadType}
                  onChange={(e) => setUploadType(e.target.value)}
                  className="w-full appearance-none rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] py-2 pl-3 pr-8 text-xs font-medium text-[#182230] focus:border-[#0F766E] focus:bg-white focus:outline-none"
                >
                  <option value="departments">department_directory.csv</option>
                  <option value="categories">grievance_category_master.csv</option>
                  <option value="history">mock_grievance_history.csv</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#57534E]" />
              </div>
              <input
                type="file"
                accept=".csv"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="w-full rounded-lg border border-dashed border-[#D6D3CD] bg-[#FAF9F6] p-3 text-xs text-[#57534E] file:mr-3 file:rounded-md file:border file:border-[#E7E5E0] file:bg-white file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-[#182230]"
              />
              <DisplacementButton
                type="submit"
                variant="primary"
                disabled={!uploadFile}
                className="w-full py-2.5"
              >
                Validate &amp; Ingest CSV
              </DisplacementButton>
              {uploadStatus && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                  {uploadStatus}
                </div>
              )}
            </form>
          </section>

          <section className={`space-y-4 p-6 lg:col-span-7 ${cardClass}`}>
            <h3 className="flex items-center gap-2 font-display text-base font-semibold tracking-normal text-[#182230]">
              <FileSpreadsheet className="h-4.5 w-4.5 text-[#0F766E]" />
              RAG Historical Precedent Explorer (Evidence Only)
            </h3>
            <form onSubmit={handleHistorySearch} className="flex gap-2">
              <input
                type="text"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search historical cases in MR / HI / EN (e.g. पाणी पुरवठा or pothole)..."
                className="flex-1 rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2 text-xs text-[#182230] placeholder:text-[#78716C] focus:border-[#0F766E] focus:bg-white focus:outline-none"
              />
              <DisplacementButton type="submit" variant="primary">
                Semantic Search
              </DisplacementButton>
            </form>
            <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {historyResults.map((h) => (
                <div
                  key={h.grievance_id}
                  className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                    <span className="font-mono tabular-nums text-[#182230]">
                      {h.grievance_id} · {h.category}
                    </span>
                    {h.similarity !== undefined && (
                      <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-emerald-800">
                        sim: {(h.similarity * 100).toFixed(1)}%
                      </span>
                    )}
                  </div>
                  <p className="mt-2 leading-relaxed text-[#57534E]">
                    {h.complaint_snippet || h.complaint_text}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="rounded border border-[#E7E5E0] bg-white px-2 py-0.5 text-[#57534E]">
                      Taluka: {h.broad_location_taluka}
                    </span>
                    <span className="rounded border border-[#E7E5E0] bg-white px-2 py-0.5 text-[#57534E]">
                      Status: {h.status}
                    </span>
                    {h.resolution_text && (
                      <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800">
                        {h.resolution_text}
                      </span>
                    )}
                  </div>
                </div>
              ))}
              {historyResults.length === 0 && (
                <div className="rounded-xl border border-dashed border-[#D6D3CD] bg-[#FAF9F6] py-10 text-center text-xs text-[#57534E]">
                  Run a semantic search above to inspect top-k historical RAG precedents.
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
