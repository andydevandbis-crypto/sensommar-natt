"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type * as LType from "leaflet";
import { Topbar } from "@/components/Topbar";
import type { AktRecord, MapStoryRow, PlaceInfo, Scenario } from "@/lib/types";

interface ChainNode {
  id: string;
  pKey: string;
  pName: string;
  treeName: string;
  year: number;
  endYear: number;
  kind: "händelse" | "flytt";
  label: string;
  placeKey: string;
  placeName: string;
  lat: number;
  lon: number;
}

interface MapToast {
  id: number;
  title: string;
  detail: string;
}

function parseYr(s?: string): number | null {
  if (!s) return null;
  const m = s.match(/\b(1[5-9]\d\d|20\d\d)\b/);
  return m ? Number(m[1]) : null;
}

function parsePt(s?: string): { lat: number; lon: number } | null {
  if (!s) return null;
  const p = s.split(/[,;\s]+/).map(Number);
  if (p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180) {
    return { lat: p[0], lon: p[1] };
  }
  return null;
}

function resolvePlace(raw: string, places: Record<string, PlaceInfo>, fb?: string) {
  const pt = parsePt(fb);
  const t = (raw || "").trim();
  const tl = t.toLowerCase();
  if (t && places[t]) {
    const x = places[t];
    return { key: t, name: x.name || t, lat: x.lat, lon: x.lon };
  }
  for (const [k, x] of Object.entries(places)) {
    if (
      k.toLowerCase() === tl ||
      (x.name && x.name.toLowerCase() === tl) ||
      (tl && x.name && x.name.toLowerCase().includes(tl))
    ) {
      return { key: k, name: x.name || k, lat: x.lat, lon: x.lon };
    }
  }
  if (pt) {
    return {
      key: tl || `${pt.lat.toFixed(3)},${pt.lon.toFixed(3)}`,
      name: t || `${pt.lat.toFixed(2)}, ${pt.lon.toFixed(2)}`,
      lat: pt.lat,
      lon: pt.lon,
    };
  }
  return null;
}

function pKey(r: AktRecord): string {
  return r.personId || String(r.id);
}

function pName(r: AktRecord): string {
  if (r.visningsnamn?.trim()) return r.visningsnamn.trim();
  const f = [r.fnamn, r.mnamn, r.enamn].filter(Boolean).join(" ").trim();
  return f || r.personId || `Person ${r.id}`;
}

export default function MapClient({
  initialStories,
  places,
  projectName,
  initialError,
  records = [],
  scenarios = [],
}: {
  initialStories: MapStoryRow[];
  places: Record<string, PlaceInfo>;
  projectName: string;
  initialError: string | null;
  records?: AktRecord[];
  scenarios?: Scenario[];
}) {
  const treeList = useMemo(() => {
    if (scenarios.length > 0) {
      return scenarios.map((sc) => sc.name).filter(Boolean);
    }
    const fromRecords = Array.from(
      new Set(records.map((r) => (r.tradNamn || "").trim()).filter(Boolean))
    );
    if (fromRecords.length > 0) return fromRecords;
    return initialStories.map((st) => st.name).filter(Boolean);
  }, [scenarios, records, initialStories]);

  const [selectedTree, setSelectedTree] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [zoomMode, setZoomMode] = useState<"tight" | "wide">("wide");
  const [stepIdx, setStepIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(2500);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [toast, setToast] = useState<MapToast | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const leafletRef = useRef<typeof LType | null>(null);
  const mapInstanceRef = useRef<LType.Map | null>(null);
  const layerGroupRef = useRef<LType.LayerGroup | null>(null);
  const hasFittedRef = useRef<boolean>(false);
  const toastTimerRef = useRef<number | null>(null);

  const filmMode = isPlaying || isFullscreen;

  const showToast = useCallback((title: string, detail: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    const id = Date.now() + Math.random();
    setToast({ id, title, detail });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const activeScenario = useMemo(
    () => scenarios.find((sc) => sc.name === selectedTree) ?? null,
    [scenarios, selectedTree]
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const scenarioNames = new Set(
      (activeScenario?.nodes_json || [])
        .map((nd) => (nd.name || "").trim().toLowerCase())
        .filter(Boolean)
    );

    return records.filter((r) => {
      const nm = pName(r).toLowerCase();
      const tr = (r.tradNamn || "").trim().toLowerCase();
      const sel = selectedTree.trim().toLowerCase();

      if (sel) {
        const directTreeMatch = tr === sel;
        const scenarioNodeMatch = scenarioNames.size > 0 && scenarioNames.has(nm);
        if (!directTreeMatch && !scenarioNodeMatch) return false;
      }

      if (!q) return true;
      const placeMatch =
        (r.handelser || []).some(
          (ev) => (ev.ort || "").toLowerCase().includes(q) || (ev.typ || "").toLowerCase().includes(q)
        ) ||
        (r.bostader || []).some(
          (b) => (b.ort || "").toLowerCase().includes(q) || (b.adress || "").toLowerCase().includes(q)
        );
      return nm.includes(q) || tr.includes(q) || placeMatch;
    });
  }, [records, selectedTree, activeScenario, searchQuery]);

  const nodes = useMemo(() => {
    const list: ChainNode[] = [];
    for (const r of filteredRecords) {
      const k = pKey(r);
      const nm = pName(r);
      const tr = selectedTree || (r.tradNamn || "").trim() || "Träd";
      for (const ev of r.handelser || []) {
        const yr = parseYr(ev.datum);
        if (yr === null) continue;
        const pl = resolvePlace(ev.ort, places);
        if (!pl) continue;
        list.push({
          id: `e-${k}-${ev.id}`,
          pKey: k,
          pName: nm,
          treeName: tr,
          year: yr,
          endYear: yr,
          kind: "händelse",
          label: ev.typ || "Händelse",
          placeKey: pl.key,
          placeName: pl.name,
          lat: pl.lat,
          lon: pl.lon,
        });
      }
      for (const b of r.bostader || []) {
        const sY = parseYr(b.franAr);
        const eY = parseYr(b.tillAr) ?? sY;
        if (sY === null || eY === null) continue;
        const pl = resolvePlace(b.ort || b.forsamling || b.adress, places, b.koordinater);
        if (!pl) continue;
        list.push({
          id: `b-${k}-${b.id}`,
          pKey: k,
          pName: nm,
          treeName: tr,
          year: sY,
          endYear: Math.max(sY, eY),
          kind: "flytt",
          label: b.adress ? `Boende: ${b.adress}` : "Boende/flytt",
          placeKey: pl.key,
          placeName: pl.name,
          lat: pl.lat,
          lon: pl.lon,
        });
      }
    }
    list.sort((a, b) => a.year - b.year || a.pName.localeCompare(b.pName, "sv"));
    return list;
  }, [filteredRecords, places, selectedTree]);

  const currentNode = nodes[stepIdx] ?? null;

  const goNext = useCallback(() => {
    if (!nodes.length) return;
    const next = Math.min(stepIdx + 1, nodes.length - 1);
    setStepIdx(next);
    const n = nodes[next];
    if (n) showToast(`${n.year} · ${n.placeName}`, `${n.pName}: ${n.label}`);
  }, [nodes, stepIdx, showToast]);

  const goPrev = useCallback(() => {
    if (!nodes.length) return;
    const prev = Math.max(stepIdx - 1, 0);
    setStepIdx(prev);
    const n = nodes[prev];
    if (n) showToast(`${n.year} · ${n.placeName}`, `${n.pName}: ${n.label}`);
  }, [nodes, stepIdx, showToast]);

  const togglePlay = useCallback(() => {
    if (!nodes.length) return;
    setIsPlaying((p) => {
      const nextPlaying = !p;
      if (nextPlaying && nodes[stepIdx]) {
        const n = nodes[stepIdx];
        showToast(`${n.year} · ${n.placeName}`, `${n.pName}: ${n.label}`);
      }
      return nextPlaying;
    });
  }, [nodes, stepIdx, showToast]);

  useEffect(() => {
    if (!isPlaying) return;
    const t = window.setInterval(() => {
      setStepIdx((cur) => {
        if (cur + 1 >= nodes.length) {
          setIsPlaying(false);
          return cur;
        }
        const nextIdx = cur + 1;
        const n = nodes[nextIdx];
        if (n) showToast(`${n.year} · ${n.placeName}`, `${n.pName}: ${n.label}`);
        return nextIdx;
      });
    }, speed);
    return () => window.clearInterval(t);
  }, [isPlaying, speed, nodes, showToast]);

  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    if (!document.fullscreenElement) el.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  }, []);

  useEffect(() => {
    const fn = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", fn);
    return () => document.removeEventListener("fullscreenchange", fn);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!mapContainerRef.current || mapInstanceRef.current) return;
      const L = (await import("leaflet")).default;
      if (cancelled || !mapContainerRef.current) return;
      leafletRef.current = L;
      const map = L.map(mapContainerRef.current, {
        center: [61.5, 15.5],
        zoom: 4,
        zoomControl: true,
        scrollWheelZoom: true,
      });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 18,
      }).addTo(map);
      const group = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
      layerGroupRef.current = group;
    })();
    return () => {
      cancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        layerGroupRef.current = null;
        hasFittedRef.current = false;
      }
    };
  }, []);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapInstanceRef.current;
    const group = layerGroupRef.current;
    if (!L || !map || !group) return;

    group.clearLayers();
    const bounds: [number, number][] = [];
    const activeSlice = nodes.slice(0, stepIdx + 1);

    const byP = new Map<string, ChainNode[]>();
    for (const n of activeSlice) {
      const arr = byP.get(n.pKey) || [];
      arr.push(n);
      byP.set(n.pKey, arr);
    }

    const colors = ["#2563eb", "#0d9488", "#9333ea", "#d97706", "#db2777"];
    let idxP = 0;

    for (const [, pNodes] of byP.entries()) {
      const col = colors[idxP % colors.length];
      idxP += 1;
      const pts: [number, number][] = pNodes.map((n) => [n.lat, n.lon]);
      if (pts.length >= 2) {
        L.polyline(pts, {
          color: col,
          weight: 3,
          opacity: 0.85,
          dashArray: "6, 8",
        }).addTo(group);
      }
      for (const n of pNodes) {
        bounds.push([n.lat, n.lon]);
        const isCurrent = currentNode?.id === n.id;
        const mk = L.circleMarker([n.lat, n.lon], {
          radius: isCurrent ? 9 : 6,
          color: isCurrent ? "#111827" : col,
          weight: isCurrent ? 3 : 2,
          fillColor: col,
          fillOpacity: 0.85,
        });
        mk.on("click", () => {
          showToast(`${n.year} · ${n.placeName}`, `${n.pName}: ${n.label}`);
        });
        mk.addTo(group);
      }
    }

    const focusZoom = zoomMode === "tight" ? 10 : 6;
    const fitMaxZoom = zoomMode === "tight" ? 10 : 6;

    if (currentNode && Number.isFinite(currentNode.lat) && Number.isFinite(currentNode.lon)) {
      map.flyTo([currentNode.lat, currentNode.lon], focusZoom, { duration: 1.0 });
    } else if (bounds.length > 0 && !hasFittedRef.current) {
      hasFittedRef.current = true;
      map.fitBounds(L.latLngBounds(bounds), { padding: [45, 45], maxZoom: fitMaxZoom });
    }
  }, [nodes, stepIdx, currentNode, zoomMode, showToast]);

  return (
    <>
      <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
      {!filmMode && <Topbar />}

      {!filmMode && initialError && (
        <div style={{ padding: "8px 20px", background: "#fff5f5", color: "#a4262c", fontSize: "13px" }}>
          {initialError}
        </div>
      )}

      <div ref={stageRef} className="mp-play-container">
        {!filmMode && (
          <div className="mp-toolbar">
            <div className="mp-tb-group">
              <select
                className="mp-tb-select"
                value={selectedTree}
                aria-label="Välj träd"
                onChange={(e) => {
                  setIsPlaying(false);
                  setSelectedTree(e.target.value);
                  setStepIdx(0);
                  hasFittedRef.current = false;
                }}
              >
                <option value="">Välj träd...</option>
                {treeList.map((tr) => (
                  <option key={tr} value={tr}>
                    {tr}
                  </option>
                ))}
              </select>

              <input
                type="search"
                value={searchQuery}
                placeholder="Sök..."
                aria-label="Sök"
                onChange={(e) => {
                  setIsPlaying(false);
                  setSearchQuery(e.target.value);
                  setStepIdx(0);
                  hasFittedRef.current = false;
                }}
                style={{
                  width: "180px",
                  padding: "4px 8px",
                  border: "1px solid #d1d5db",
                  borderRadius: "4px",
                  background: "#fff",
                  fontSize: "13px",
                }}
              />

              <select
                className="mp-tb-select"
                value={speed}
                aria-label="Hastighet"
                onChange={(e) => setSpeed(Number(e.target.value))}
              >
                <option value={4000}>Lugn (4s)</option>
                <option value={2500}>Normal (2.5s)</option>
                <option value={1500}>Snabb (1.5s)</option>
              </select>

              <select
                className="mp-tb-select"
                value={zoomMode}
                aria-label="Zoomläge"
                onChange={(e) => {
                  setZoomMode(e.target.value === "tight" ? "tight" : "wide");
                  hasFittedRef.current = false;
                }}
              >
                <option value="wide">Minimal zoom</option>
                <option value="tight">Stor zoom</option>
              </select>
            </div>

            <div className="mp-tb-current">
              <span className="mp-tb-current-year">{currentNode ? currentNode.year : "—"}</span>
              <span className="mp-tb-current-loc">
                {selectedTree || projectName || ""}
                {currentNode ? ` · ${currentNode.placeName}` : ""}
              </span>
            </div>

            <div className="mp-tb-group">
              <button className="mp-tb-btn" type="button" onClick={toggleFullscreen}>
                <span>{isFullscreen ? "Stäng" : "Helskärm"}</span>
              </button>
            </div>
          </div>
        )}

        <div className="mp-main" style={{ position: "relative" }}>
          <div className="mp-map-wrap">
            <div ref={mapContainerRef} style={{ width: "100%", height: "100%", minHeight: "520px", zIndex: 1 }} />
          </div>

          {toast && (
            <div
              style={{
                position: "absolute",
                top: "14px",
                left: "14px",
                zIndex: 500,
                maxWidth: "340px",
                background: "rgba(17, 24, 39, 0.92)",
                color: "#fff",
                padding: "10px 14px",
                borderRadius: "8px",
                boxShadow: "0 6px 20px rgba(0,0,0,0.22)",
                pointerEvents: "none",
              }}
            >
              <div style={{ fontSize: "12px", fontWeight: 700, color: "#fcd34d" }}>{toast.title}</div>
              <div style={{ fontSize: "13px", marginTop: "2px", lineHeight: 1.35 }}>{toast.detail}</div>
            </div>
          )}
        </div>

        <div className="mp-dock">
          <div className="mp-dock-head">
            <span className="mp-dock-label">
              {currentNode ? `${currentNode.year} · ${currentNode.placeName}` : "Händelser"}
            </span>
            <span className="mp-dock-spacer" />
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                className="mp-tb-btn"
                type="button"
                disabled={!nodes.length || stepIdx <= 0}
                onClick={goPrev}
              >
                Tillbaka
              </button>
              <button
                className="mp-tb-btn mp-tb-primary"
                type="button"
                disabled={!nodes.length}
                onClick={togglePlay}
              >
                <span>{isPlaying ? "Stopp" : "Play"}</span>
              </button>
              <button
                className="mp-tb-btn"
                type="button"
                disabled={!nodes.length || stepIdx >= nodes.length - 1}
                onClick={goNext}
              >
                Nästa steg
              </button>
            </div>
          </div>

          <div className="mp-dock-options">
            {!currentNode ? (
              <div className="mp-option-card is-end">
                <div className="mp-end-marker">
                  <div className="mp-end-marker-title">Inga händelser att visa</div>
                  <div className="mp-end-marker-sub">Välj träd i listan ovan</div>
                </div>
              </div>
            ) : (
              <div className="mp-option-card is-single">
                <span className="mp-option-card-year">{currentNode.year}</span>
                <span className="mp-option-card-text">
                  {currentNode.pName} – {currentNode.label}
                </span>
                <span className="mp-option-card-place">{currentNode.placeName}</span>
                <span className="mp-option-card-kind">{currentNode.kind}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
