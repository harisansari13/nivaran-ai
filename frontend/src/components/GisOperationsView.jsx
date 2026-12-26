import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown,
  Database,
  Download,
  FileSpreadsheet,
  History,
  Lock,
  LogOut,
  MapPin,
  RotateCcw,
  Search,
  ShieldCheck,
  UploadCloud,
  Wrench,
  X,
} from "lucide-react";
import { api } from "../api";
import AuthCard from "./AuthCard";
import {
  DISCLOSURE_VARIANTS,
  EASE_SNAP,
  EASE_SMOOTH,
  SPRING_SNAPPY,
} from "../lib/motion";
import {
  DisplacementButton,
  KineticLoader,
  PageHeaderBanner,
  StatusBadge,
} from "./ui/Primitives";

const MAX_CSV_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB (matches backend MAX_CSV_UPLOAD_BYTES)

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapeCsvCell(value) {
  let str = String(value ?? "");
  // Neutralize spreadsheet formula-injection prefixes
  if (/^[\s]*[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const GOOGLE_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "").trim();

const NANDED_CENTER = { lat: 19.1383, lng: 77.321 };

// Broad Nanded District Taluka centroids only (no street-level coordinates)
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

// Low-saturation light civic map style matching Deep Slate Navy, Sky Aqua & Forest Emerald
const LIGHT_CIVIC_MAP_STYLES = [
  { elementType: "geometry", stylers: [{ color: "#F7FAFB" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#36415A" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#FFFFFF" }] },
  {
    featureType: "administrative",
    elementType: "geometry.stroke",
    stylers: [{ color: "#9ED3DC" }],
  },
  {
    featureType: "administrative.locality",
    elementType: "labels.text.fill",
    stylers: [{ color: "#36415A" }],
  },
  {
    featureType: "poi",
    stylers: [{ visibility: "off" }],
  },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ visibility: "on" }, { color: "#E4F2EC" }],
  },
  {
    featureType: "road",
    elementType: "geometry",
    stylers: [{ color: "#FFFFFF" }],
  },
  {
    featureType: "road",
    elementType: "geometry.stroke",
    stylers: [{ color: "#D6E3E8" }],
  },
  {
    featureType: "road",
    elementType: "labels.icon",
    stylers: [{ visibility: "off" }],
  },
  {
    featureType: "transit",
    stylers: [{ visibility: "off" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#CDE8ED" }],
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
  if (group.sensitive > 0) return "#BE123C";
  if (group.slaRisk > 0) return "#B45309";
  return "#2A835F";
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
      const riskColor = m.sla_breach_risk ? "#B45309" : "#2A835F";
      const badgeColor = isProtected
        ? "#BE123C"
        : m.sla_breach_risk
        ? "#B45309"
        : "#2A835F";

      return `<div style="padding:7px 0;border-top:1px solid rgba(54,65,90,0.14);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong style="color:${badgeColor};font-family:'JetBrains Mono',monospace;font-size:11px;">${escapeHtml(
        m.grievance_id
      )}</strong>
          <span style="font-family:'JetBrains Mono',monospace;font-size:10px;color:#36415A;background:#F7FAFB;border:1px solid rgba(54,65,90,0.2);border-radius:4px;padding:1px 5px;">${escapeHtml(
            m.category_id || "GENERAL"
          )}</span>
        </div>
        <div style="margin-top:3px;font-size:11px;color:#36415A;">
          Status: <strong>${escapeHtml(
            m.status || "OPEN"
          )}</strong> · SLA Risk: <strong style="color:${riskColor};">${riskLabel}</strong>
        </div>
        <div style="margin-top:2px;font-size:11px;color:${
          isProtected ? "#BE123C" : "#36415A"
        };opacity:${isProtected ? "1" : "0.75"};font-weight:${isProtected ? "600" : "400"};">
          ${escapeHtml(localityDisplay)}
        </div>
      </div>`;
    })
    .join("");

  const remaining = group.tickets.length - 6;
  const moreHtml =
    remaining > 0
      ? `<div style="padding-top:6px;border-top:1px solid rgba(54,65,90,0.14);font-size:11px;color:#36415A;font-family:'JetBrains Mono',monospace;">+${remaining} more ticket${
          remaining === 1 ? "" : "s"
        } in ${escapeHtml(group.taluka)} centroid</div>`
      : "";

  return `<div style="font-family:Inter,sans-serif;min-width:240px;max-width:300px;color:#36415A;line-height:1.45;">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:6px;">
      <div>
        <div style="font-size:13px;font-weight:700;color:#36415A;">${escapeHtml(
          group.taluka
        )} Taluka</div>
        <div style="font-size:10px;color:#36415A;opacity:0.75;">Broad Centroid · PII Masked</div>
      </div>
      <span style="font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;color:#2A835F;background:rgba(42,131,95,0.10);border:1px solid rgba(42,131,95,0.35);border-radius:6px;padding:2px 7px;">${
        group.total
      } Ticket${group.total === 1 ? "" : "s"}</span>
    </div>
    ${rowsHtml}
    ${moreHtml}
  </div>`;
}

const cardClass =
  "rounded-2xl border border-[#36415A]/20 bg-white shadow-[0_1px_2px_rgba(54,65,90,0.04),0_12px_28px_-14px_rgba(54,65,90,0.12)]";

export default function GisOperationsView({
  authUser,
  onAuthenticated,
  onSignOut,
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
  const [gisCategoryFilter, setGisCategoryFilter] = useState("ALL");
  const [gisSlaFilter, setGisSlaFilter] = useState("ALL");
  const [mapProviderFailed, setMapProviderFailed] = useState(false);
  const [actorFilter, setActorFilter] = useState("");
  const [auditSearch, setAuditSearch] = useState("");
  const [verifyingLedger, setVerifyingLedger] = useState(false);
  const [ledgerVerifyResult, setLedgerVerifyResult] = useState(null);
  const [ledgerVerifyError, setLedgerVerifyError] = useState("");
  const [uploadType, setUploadType] = useState("history");
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadingCsv, setUploadingCsv] = useState(false);
  const [uploadStatus, setUploadStatus] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyResults, setHistoryResults] = useState([]);
  const [hasSearchedHistory, setHasSearchedHistory] = useState(false);
  const [searchGeneration, setSearchGeneration] = useState(0);

  const markers = analytics?.gis_markers || [];

  const categoryNameById = useMemo(() => {
    const map = {};
    (categories || []).forEach((c) => {
      if (c?.category_id) {
        map[c.category_id] = c.category || c.category_id;
      }
    });
    return map;
  }, [categories]);

  const gisCategoryOptions = useMemo(() => {
    const ids = new Set();
    markers.forEach((m) => {
      if (m.category_id) ids.add(m.category_id);
    });
    return Array.from(ids).map((id) => ({
      id,
      label: categoryNameById[id] || id,
    }));
  }, [markers, categoryNameById]);

  const filteredMarkers = useMemo(() => {
    return markers.filter((m) => {
      if (gisCategoryFilter !== "ALL" && m.category_id !== gisCategoryFilter) {
        return false;
      }
      if (gisSlaFilter === "SENSITIVE" && !m.sensitive) {
        return false;
      }
      if (gisSlaFilter === "SLA_RISK" && (!m.sla_breach_risk || m.sensitive)) {
        return false;
      }
      if (gisSlaFilter === "ON_TRACK" && (m.sla_breach_risk || m.sensitive)) {
        return false;
      }
      return true;
    });
  }, [markers, gisCategoryFilter, gisSlaFilter]);

  const talukaGroups = useMemo(() => {
    const map = {};
    filteredMarkers.forEach((m) => {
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
  }, [filteredMarkers]);

  const totalSensitiveMasked = useMemo(
    () => filteredMarkers.filter((m) => m.sensitive).length,
    [filteredMarkers]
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

  const handleSelectCsvFile = (file) => {
    setUploadStatus("");
    setUploadError("");
    if (!file) {
      setUploadFile(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setUploadFile(null);
      setUploadError("Only .csv dataset files are accepted.");
      return;
    }
    if (file.size === 0) {
      setUploadFile(null);
      setUploadError("Selected CSV file is empty.");
      return;
    }
    if (file.size > MAX_CSV_UPLOAD_BYTES) {
      setUploadFile(null);
      setUploadError(
        `File exceeds 5 MB limit (${formatFileSize(file.size)} selected).`
      );
      return;
    }
    setUploadFile(file);
  };

  const handleUploadCsv = async (e) => {
    e.preventDefault();
    if (!uploadFile || uploadingCsv) return;
    setUploadingCsv(true);
    setUploadError("");
    setUploadStatus("Validating schema & ingesting CSV...");
    try {
      const res = await api.uploadDataset(uploadType, uploadFile);
      setUploadStatus(
        `Successfully ingested ${res.rows_ingested} rows into ${res.dataset_type} (${res.filename || uploadFile.name}).`
      );
      setUploadFile(null);
      onRefresh();
    } catch (err) {
      setUploadStatus("");
      setUploadError(`Validation Error: ${err.message}`);
    } finally {
      setUploadingCsv(false);
    }
  };

  const handleHistorySearch = async (e) => {
    e.preventDefault();
    setHasSearchedHistory(true);
    try {
      const res = await api.searchHistory(historyQuery);
      setHistoryResults(res.history || []);
      setSearchGeneration((g) => g + 1);
    } catch {
      setHistoryResults([]);
      setSearchGeneration((g) => g + 1);
    }
  };

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return (auditLogs || []).filter((l) => {
      if (actorFilter && l.actor !== actorFilter) return false;
      if (q) {
        const haystack = [
          l.grievance_id,
          l.actor,
          l.model_or_agent,
          l.tool_or_action,
          l.policy_rule_applied,
          l.reasoning,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [auditLogs, actorFilter, auditSearch]);

  const handleExportAuditCsv = () => {
    const headers = [
      "Timestamp",
      "Actor",
      "Agent_or_Model",
      "Tool_or_Action",
      "Grievance_ID",
      "Policy_Rule",
      "Reasoning",
    ];
    const rows = filteredLogs.map((l) => [
      new Date(l.created_at).toISOString(),
      l.actor || "",
      l.model_or_agent || "",
      l.tool_or_action || "",
      l.grievance_id || "",
      l.policy_rule_applied || "",
      l.reasoning || "",
    ]);
    const csvContent = [
      headers.map(escapeCsvCell).join(","),
      ...rows.map((r) => r.map(escapeCsvCell).join(",")),
    ].join("\r\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `nivaran-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleVerifyAuditLedger = async () => {
    if (verifyingLedger) return;
    setVerifyingLedger(true);
    setLedgerVerifyError("");
    try {
      const res = await api.verifyAuditLedger();
      setLedgerVerifyResult(res);
    } catch (err) {
      setLedgerVerifyResult(null);
      setLedgerVerifyError(err.message || "Unable to verify audit ledger.");
    } finally {
      setVerifyingLedger(false);
    }
  };

  const subTabs = [
    { id: "gis", label: "GIS Map", icon: MapPin },
    {
      id: "workorders",
      label: authUser ? `Work-Orders (${workOrders.length})` : "Work-Orders",
      icon: Wrench,
    },
    {
      id: "audit",
      label: authUser ? `Audit Logs (${auditLogs.length})` : "Audit Logs",
      icon: History,
    },
    { id: "datasets", label: "Datasets & RAG", icon: Database },
  ];

  const maxTalukaCount = talukaGroups[0]?.total || 1;
  const visibleHistoryResults = historyResults.slice(0, 10);

  return (
    <div className="space-y-6">
      <PageHeaderBanner
        icon={MapPin}
        titleLead="GIS Map &"
        titleAccent="Audit Logs"
        rightSlot={
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex flex-wrap gap-1 rounded-xl border border-[#36415A]/20 bg-[#F7FAFB] p-1">
              {subTabs.map((t) => {
                const Icon = t.icon;
                const active = subTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSubTab(t.id)}
                    className={`relative z-10 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold tracking-normal transition-colors duration-150 ${
                      active ? "text-white" : "text-[#36415A]/80 hover:bg-[#9ED3DC]/25 hover:text-[#36415A]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="gis-subtab-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 -z-10 rounded-lg bg-[#36415A] shadow-sm"
                      />
                    )}
                    <Icon className={`h-3.5 w-3.5 ${active ? "text-white" : "text-[#36415A]/70"}`} />
                    {t.label}
                  </button>
                );
              })}
            </div>
            {authUser && (
              <DisplacementButton type="button" variant="secondary" onClick={onSignOut}>
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </DisplacementButton>
            )}
          </div>
        }
      />

      {/* Nanded District Grievance Map + Taluka Breakdown Split */}
      {subTab === "gis" && (
        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
          <section className={`p-5 lg:col-span-8 ${cardClass}`}>
            <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="font-display text-base font-semibold tracking-normal text-[#36415A]">
                  Nanded District Grievance Map
                </h3>
                {(selectedTaluka || gisCategoryFilter !== "ALL" || gisSlaFilter !== "ALL") && (
                  <button
                    type="button"
                    onClick={() => {
                      setGisCategoryFilter("ALL");
                      setGisSlaFilter("ALL");
                      resetMapView();
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[#36415A]/20 bg-[#F7FAFB] px-2 py-0.5 text-[11px] font-semibold text-[#36415A] transition-colors duration-150 hover:border-[#9ED3DC] hover:bg-[#9ED3DC]/30"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset View
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-[#36415A] sm:shrink-0">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#2A835F]" />
                  On Track
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#B45309]" />
                  SLA Risk
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#BE123C]" />
                  Sensitive
                </span>
              </div>
            </div>

            {/* Compact GIS Filter Pills (SLA Status + Category) */}
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#36415A]/15 bg-[#F7FAFB] px-3 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  ["ALL", "All Status"],
                  ["ON_TRACK", "On Track"],
                  ["SLA_RISK", "SLA Risk"],
                  ["SENSITIVE", "Sensitive"],
                ].map(([key, label]) => {
                  const active = gisSlaFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setGisSlaFilter(key)}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors duration-150 ${
                        active
                          ? "border-[#36415A] bg-[#36415A] text-white"
                          : "border-[#36415A]/15 bg-white text-[#36415A] hover:border-[#9ED3DC] hover:bg-[#9ED3DC]/25"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {gisCategoryOptions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGisCategoryFilter("ALL")}
                    className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors duration-150 ${
                      gisCategoryFilter === "ALL"
                        ? "border-[#2A835F] bg-[#2A835F] text-white"
                        : "border-[#36415A]/15 bg-white text-[#36415A] hover:border-[#9ED3DC]"
                    }`}
                  >
                    All Categories
                  </button>
                  {gisCategoryOptions.slice(0, 5).map((cat) => {
                    const active = gisCategoryFilter === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setGisCategoryFilter(cat.id)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors duration-150 ${
                          active
                            ? "border-[#2A835F] bg-[#2A835F] text-white"
                            : "border-[#36415A]/15 bg-white text-[#36415A] hover:border-[#9ED3DC]"
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div
              ref={mapContainerRef}
              className="h-[400px] w-full overflow-hidden rounded-xl border border-[#36415A]/20 bg-[#F7FAFB] sm:h-[500px]"
            />
            <p className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-[#36415A]/75">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#2A835F]" />
              Public map displays broad taluka centroids only (DPDP privacy safe).
            </p>
          </section>

          {/* Taluka Breakdown + Privacy Guardrail */}
          <aside className={`flex flex-col justify-between gap-5 p-5 lg:col-span-4 ${cardClass}`}>
            <div>
              <div className="border-b border-[#36415A]/15 pb-3.5">
                <h3 className="font-display text-base font-semibold tracking-normal text-[#36415A]">
                  Taluka Breakdown
                </h3>
              </div>

              <div className="mt-4 max-h-[360px] space-y-2.5 overflow-y-auto pr-1">
                {talukaGroups.length > 0 ? (
                  talukaGroups.map((item) => {
                    const ratio = Math.max(0.12, item.total / maxTalukaCount);
                    const isSelected = selectedTaluka === item.taluka;
                    const barFill =
                      item.sensitive > 0
                        ? "bg-[#BE123C]"
                        : item.slaRisk > 0
                        ? "bg-[#B45309]"
                        : "bg-[#2A835F]";

                    return (
                      <motion.button
                        key={item.taluka}
                        whileTap={{ scale: 0.99 }}
                        type="button"
                        onClick={() => focusTalukaOnMap(item)}
                        className={`w-full rounded-xl border p-3 text-left transition-colors duration-150 ${
                          isSelected
                            ? "border-[#78BAC6] bg-[#9ED3DC]/35 shadow-2xs"
                            : "border-[#36415A]/15 bg-[#F7FAFB] hover:border-[#9ED3DC] hover:bg-white"
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1.5 font-semibold text-[#36415A]">
                            <MapPin className="h-3.5 w-3.5 text-[#2A835F]" />
                            {item.taluka}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-[#36415A]">
                            {item.total} ticket{item.total === 1 ? "" : "s"}
                          </span>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#36415A]/12">
                          <motion.div
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: ratio }}
                            transition={{ duration: 0.45, ease: EASE_SMOOTH }}
                            className={`h-full w-full origin-left rounded-full ${barFill}`}
                          />
                        </div>
                        <div className="mt-2 flex items-center gap-3 text-[11px] tabular-nums text-[#36415A]/75">
                          <span className="font-semibold text-[#B45309]">
                            SLA Risk: {item.slaRisk}
                          </span>
                          <span>·</span>
                          <span className="font-semibold text-[#BE123C]">
                            Sensitive: {item.sensitive}
                          </span>
                        </div>
                      </motion.button>
                    );
                  })
                ) : (
                  <div className="rounded-xl border border-dashed border-[#36415A]/30 bg-[#F7FAFB] p-6 text-center text-xs text-[#36415A]/75">
                    {markers.length === 0
                      ? "No active grievances plotted yet."
                      : "No taluka centroids match your selected GIS filters."}
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-[#78BAC6] bg-[#9ED3DC]/35 p-4">
              <p className="text-xs leading-relaxed text-[#36415A]">
                <span className="font-bold text-[#36415A]">Privacy Guardrail:</span>{" "}
                Broad Taluka centroids only — exact addresses and identities are masked.
              </p>
              <div className="mt-3 flex items-center justify-between border-t border-[#78BAC6]/60 pt-2.5 text-xs tabular-nums text-[#36415A]">
                <span className="flex items-center gap-1.5 font-semibold">
                  <Lock className="h-3 w-3 text-[#BE123C]" /> Identity-Hidden Cases
                </span>
                <strong className="font-mono text-[#36415A]">
                  {totalSensitiveMasked}
                </strong>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Mock Work-Orders Table */}
      {subTab === "workorders" && (
        !authUser ? (
          <div className="py-4">
            <AuthCard
              title="Sign In to View Work-Orders"
              subtitle="Mock department work-orders and simulated webhook payloads require Officer or Admin authentication."
              onAuthenticated={onAuthenticated}
            />
          </div>
        ) : (
        <section className={`p-5 ${cardClass}`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#36415A]/15 pb-3.5">
            <h3 className="font-display text-base font-semibold tracking-normal text-[#36415A]">
              Mock Work-Orders
            </h3>
            <span className="rounded-full border border-[#9ED3DC] bg-[#9ED3DC]/30 px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#36415A]">
              {workOrders.length} Dispatched (Demo Webhook Sim)
            </span>
          </div>
          <div className="overflow-x-auto rounded-xl border border-[#36415A]/20">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#36415A]/15 bg-[#F7FAFB] text-[11px] font-bold uppercase tracking-wide text-[#36415A]/75">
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
              <tbody className="divide-y divide-[#36415A]/12 bg-white">
                {workOrders.map((w) => (
                  <tr key={w.work_order_id} className="transition-colors duration-150 hover:bg-[#F7FAFB]">
                    <td className="px-4 py-3 font-mono font-bold tabular-nums text-[#36415A]">
                      {w.work_order_id}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold tabular-nums text-[#2A835F]">
                      {w.grievance_id}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#36415A]/80">
                      {w.department_id}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          w.action_type === "ESCALATION"
                            ? "border-rose-300 bg-rose-50 text-[#BE123C]"
                            : "border-[#36415A]/20 bg-[#F7FAFB] text-[#36415A]"
                        }`}
                      >
                        {w.action_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[#36415A]/75">
                      {w.mock_webhook_id}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={w.status} />
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 font-mono text-[11px] text-[#36415A]/75">
                      {JSON.stringify(w.payload)}
                    </td>
                  </tr>
                ))}
                {workOrders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[#36415A]/75">
                      No mock work-orders dispatched yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        )
      )}

      {/* Immutable Audit Logs Table */}
      {subTab === "audit" && (
        !authUser ? (
          <div className="py-4">
            <AuthCard
              title="Sign In to View Audit Logs"
              subtitle="The immutable AI_SYSTEM, HUMAN_OFFICER, ADMIN, and CITIZEN audit trail requires Officer or Admin authentication."
              onAuthenticated={onAuthenticated}
            />
          </div>
        ) : (
        <section className={`p-5 ${cardClass}`}>
          <div className="mb-4 flex flex-col gap-3 border-b border-[#36415A]/15 pb-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="font-display text-base font-semibold tracking-normal text-[#36415A]">
                Audit Logs
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#9ED3DC] bg-[#9ED3DC]/30 px-2.5 py-0.5 text-[11px] font-semibold text-[#36415A]">
                <Lock className="h-3 w-3 text-[#2A835F]" />
                Append-Only Trail (Read-Only)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[200px] flex-1 sm:w-64 sm:flex-none">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#36415A]/55" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search ID, rule, or action..."
                  className="w-full rounded-lg border-[1.5px] border-[#36415A]/45 bg-[#FCFEFE] py-1.5 pl-8 pr-8 text-xs text-[#36415A] placeholder:text-[#36415A]/45 hover:border-[#36415A]/70 focus:border-[#2A835F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
                />
                {auditSearch && (
                  <button
                    type="button"
                    onClick={() => setAuditSearch("")}
                    aria-label="Clear audit search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#36415A]/60 hover:bg-[#9ED3DC]/30"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="relative">
                <select
                  aria-label="Filter Audit Actor"
                  value={actorFilter}
                  onChange={(e) => setActorFilter(e.target.value)}
                  className="appearance-none rounded-lg border-[1.5px] border-[#36415A]/45 bg-[#FCFEFE] py-1.5 pl-3 pr-8 text-xs font-semibold text-[#36415A] hover:border-[#36415A]/70 focus:border-[#2A835F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
                >
                  <option value="">All Actors</option>
                  <option value="CITIZEN">CITIZEN</option>
                  <option value="AI_SYSTEM">AI_SYSTEM</option>
                  <option value="HUMAN_OFFICER">HUMAN_OFFICER</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#36415A]/75" />
              </div>

              <DisplacementButton
                type="button"
                variant="secondary"
                disabled={filteredLogs.length === 0}
                onClick={handleExportAuditCsv}
              >
                <Download className="h-3.5 w-3.5 text-[#2A835F]" />
                Export CSV
              </DisplacementButton>

              <DisplacementButton
                type="button"
                variant="primary"
                disabled={verifyingLedger}
                onClick={handleVerifyAuditLedger}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {verifyingLedger ? "Verifying..." : "Verify Ledger Integrity"}
              </DisplacementButton>
            </div>
          </div>

          <AnimatePresence initial={false}>
            {ledgerVerifyError && (
              <motion.div
                key="ledger-verify-error"
                variants={DISCLOSURE_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                role="alert"
                className="mb-4 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-[#BE123C]"
              >
                {ledgerVerifyError}
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence initial={false}>
            {ledgerVerifyResult && (
              <motion.div
                key={`ledger-verify-${ledgerVerifyResult.valid}`}
                variants={DISCLOSURE_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                role="status"
                className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
                  ledgerVerifyResult.valid
                    ? "border-[#2A835F]/40 bg-[#ECFDF5] text-[#2A835F]"
                    : "border-rose-300 bg-rose-50 text-[#BE123C]"
                }`}
              >
                <span className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  {ledgerVerifyResult.valid ? (
                    <>
                      Ledger Verified ({ledgerVerifyResult.verified_chain_entries} chained{" "}
                      {ledgerVerifyResult.verified_chain_entries === 1 ? "entry" : "entries"}
                      {ledgerVerifyResult.head_hash
                        ? ` · Head: ${ledgerVerifyResult.head_hash.slice(0, 4)}...${ledgerVerifyResult.head_hash.slice(-4)}`
                        : ""}
                      )
                    </>
                  ) : (
                    <>Tampering Detected at Entry {ledgerVerifyResult.first_tampered_id}</>
                  )}
                </span>
                {ledgerVerifyResult.legacy_unhashed_entries > 0 && (
                  <span className="font-mono text-[11px] opacity-80">
                    {ledgerVerifyResult.legacy_unhashed_entries} legacy unhashed skipped
                  </span>
                )}
              </motion.div>
            )}
          </AnimatePresence>
          <div className="overflow-x-auto rounded-xl border border-[#36415A]/20">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#36415A]/15 bg-[#F7FAFB] text-[11px] font-bold uppercase tracking-wide text-[#36415A]/75">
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
              <tbody className="divide-y divide-[#36415A]/12 bg-white">
                {filteredLogs.length > 0 ? (
                  filteredLogs.map((l) => (
                    <tr key={l.log_id} className="transition-colors duration-150 hover:bg-[#F7FAFB]">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] tabular-nums text-[#36415A]/75">
                        {new Date(l.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${
                            l.actor === "AI_SYSTEM"
                              ? "border-[#78BAC6] bg-[#9ED3DC]/35 text-[#36415A]"
                              : l.actor === "HUMAN_OFFICER" || l.actor === "ADMIN"
                              ? "border-[#2A835F]/35 bg-[#2A835F]/10 text-[#2A835F]"
                              : "border-amber-300 bg-amber-50 text-[#B45309]"
                          }`}
                        >
                          {l.actor}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#36415A]/80">
                        {l.model_or_agent}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] font-semibold text-[#36415A]">
                        {l.tool_or_action}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold tabular-nums text-[#2A835F]">
                        {l.grievance_id || "—"}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#36415A]/75">
                        {l.policy_rule_applied}
                      </td>
                      <td className="max-w-md px-4 py-3 leading-relaxed text-[#36415A]/85">
                        {l.reasoning}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[#36415A]/75">
                      {auditLogs.length === 0
                        ? "No audit entries recorded yet."
                        : "No audit logs match the selected actor or search query."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        )
      )}

      {/* Datasets & RAG Precedent Explorer */}
      {subTab === "datasets" && (
        !authUser ? (
          <div className="py-4">
            <AuthCard
              title="Sign In for Datasets & RAG Search"
              subtitle="Historical RAG precedent search requires Officer or Admin authentication; live CSV dataset upload requires Admin privileges."
              onAuthenticated={onAuthenticated}
            />
          </div>
        ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className={`space-y-4 p-6 lg:col-span-5 ${cardClass}`}>
            <h3 className="flex items-center gap-2 font-display text-base font-semibold tracking-normal text-[#36415A]">
              <UploadCloud className="h-4.5 w-4.5 text-[#2A835F]" />
              Live CSV Refresh
            </h3>
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#36415A]/15 bg-[#F7FAFB] p-3.5 text-center text-xs tabular-nums">
              <div>
                <div className="text-[11px] font-semibold text-[#36415A]/70">Categories</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#36415A]">
                  {categories.length}
                </div>
              </div>
              <div className="border-x border-[#36415A]/15">
                <div className="text-[11px] font-semibold text-[#36415A]/70">Depts</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#36415A]">
                  {departments.length}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-[#36415A]/70">RAG Rows</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#2A835F]">
                  {analytics?.kpis?.historical_rag_records ?? 0}
                </div>
              </div>
            </div>

            <form onSubmit={handleUploadCsv} className="space-y-3">
              <div className="relative">
                <select
                  value={uploadType}
                  onChange={(e) => setUploadType(e.target.value)}
                  className="w-full appearance-none rounded-lg border-[1.5px] border-[#36415A]/45 bg-[#FCFEFE] py-2 pl-3 pr-8 text-xs font-semibold text-[#36415A] hover:border-[#36415A]/70 focus:border-[#2A835F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
                >
                  <option value="departments">department_directory.csv</option>
                  <option value="categories">grievance_category_master.csv</option>
                  <option value="history">mock_grievance_history.csv</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#36415A]/75" />
              </div>

              <label className="block cursor-pointer rounded-xl border-[1.5px] border-dashed border-[#36415A]/45 bg-[#FCFEFE] p-4 text-center transition-colors duration-150 hover:border-[#2A835F] hover:bg-white">
                <UploadCloud className="mx-auto h-6 w-6 text-[#2A835F]" />
                <div className="mt-2 text-xs font-semibold text-[#36415A]">
                  Click to choose a CSV dataset file
                </div>
                <div className="mt-0.5 text-[11px] text-[#36415A]/65">
                  Accepted format: <span className="font-mono font-semibold">.csv</span> · Max size:{" "}
                  <span className="font-mono font-semibold">5 MB</span>
                </div>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  disabled={uploadingCsv}
                  onChange={(e) => handleSelectCsvFile(e.target.files?.[0] || null)}
                  className="sr-only"
                />
              </label>

              {uploadFile && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#9ED3DC] bg-[#9ED3DC]/25 px-3 py-2 text-xs text-[#36415A]">
                  <div className="min-w-0 truncate">
                    <span className="font-mono font-bold">{uploadFile.name}</span>{" "}
                    <span className="font-mono text-[11px] text-[#36415A]/75">
                      ({formatFileSize(uploadFile.size)})
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={uploadingCsv}
                    onClick={() => setUploadFile(null)}
                    className="rounded p-0.5 text-[#36415A]/70 hover:bg-white hover:text-[#36415A]"
                    aria-label="Clear selected CSV file"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <DisplacementButton
                type="submit"
                variant="emerald"
                disabled={!uploadFile || uploadingCsv || authUser.role !== "ADMIN"}
                className="w-full py-2.5"
              >
                {uploadingCsv ? (
                  <KineticLoader label="Validating & Ingesting CSV" />
                ) : (
                  "Validate & Ingest CSV"
                )}
              </DisplacementButton>
              {authUser.role !== "ADMIN" && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-[#B45309]">
                  Admin role required to upload master CSV datasets (signed in as{" "}
                  <span className="font-mono font-semibold">{authUser.role}</span>).
                </div>
              )}
              {uploadError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-[#BE123C]"
                >
                  {uploadError}
                </div>
              )}
              {uploadStatus && (
                <div className="rounded-lg border border-[#2A835F]/35 bg-[#ECFDF5] px-3 py-2 text-xs font-semibold text-[#2A835F]">
                  {uploadStatus}
                </div>
              )}
            </form>
          </section>

          <section className={`space-y-4 p-6 lg:col-span-7 ${cardClass}`}>
            <h3 className="flex items-center gap-2 font-display text-base font-semibold tracking-normal text-[#36415A]">
              <FileSpreadsheet className="h-4.5 w-4.5 text-[#2A835F]" />
              RAG Precedent Explorer
            </h3>
            <form onSubmit={handleHistorySearch} className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search historical cases in MR / HI / EN (e.g. पाणी पुरवठा or pothole)..."
                className="flex-1 rounded-lg border-[1.5px] border-[#36415A]/45 bg-[#FCFEFE] px-3.5 py-2 text-xs text-[#36415A] placeholder:text-[#36415A]/45 hover:border-[#36415A]/70 focus:border-[#2A835F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9ED3DC]/70"
              />
              <DisplacementButton type="submit" variant="primary" className="shrink-0">
                Semantic Search
              </DisplacementButton>
            </form>
            <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {visibleHistoryResults.length > 0 ? (
                <motion.div
                  key={searchGeneration}
                  initial="hidden"
                  animate="visible"
                  variants={{
                    hidden: { opacity: 0 },
                    visible: {
                      opacity: 1,
                      transition: { staggerChildren: 0.03 },
                    },
                  }}
                  className="space-y-2.5"
                >
                  {visibleHistoryResults.map((h) => (
                    <motion.div
                      key={h.grievance_id}
                      variants={{
                        hidden: { opacity: 0, y: 6 },
                        visible: {
                          opacity: 1,
                          y: 0,
                          transition: { duration: 0.2, ease: EASE_SMOOTH },
                        },
                      }}
                      className="rounded-xl border border-[#36415A]/20 bg-white p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                        <span className="font-mono tabular-nums text-[#36415A]">
                          {h.grievance_id} · {h.category}
                        </span>
                        {h.similarity !== undefined && (
                          <span className="rounded-md border border-[#2A835F]/35 bg-[#2A835F]/10 px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#2A835F]">
                            sim: {(h.similarity * 100).toFixed(1)}%
                          </span>
                        )}
                      </div>
                      <p className="mt-2 leading-relaxed text-[#36415A]/85">
                        {h.complaint_snippet || h.complaint_text}
                      </p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="rounded border border-[#36415A]/15 bg-[#F7FAFB] px-2 py-0.5 text-[#36415A]">
                          Taluka: {h.broad_location_taluka}
                        </span>
                        <span className="rounded border border-[#36415A]/15 bg-[#F7FAFB] px-2 py-0.5 text-[#36415A]">
                          Status: {h.status}
                        </span>
                        {h.resolution_text && (
                          <span className="rounded border border-[#2A835F]/30 bg-[#2A835F]/10 px-2 py-0.5 text-[#2A835F]">
                            {h.resolution_text}
                          </span>
                        )}
                      </div>
                    </motion.div>
                  ))}
                </motion.div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#36415A]/25 bg-[#F7FAFB] py-10 text-center text-xs text-[#36415A]/75">
                  {hasSearchedHistory
                    ? "No matching historical RAG precedents found for that query."
                    : "Run a semantic search above to inspect top-k historical RAG precedents."}
                </div>
              )}
            </div>
          </section>
        </div>
        )
      )}
    </div>
  );
}
