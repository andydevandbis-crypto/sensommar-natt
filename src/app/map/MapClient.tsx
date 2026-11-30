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
  isMoveStep: boolean;
  prevNodeId?: string;
  label: string;
  address?: string;
  fromPlaceName?: string;
  toPlaceName: string;
  placeKey: string;
  placeName: string;
  detailText: string;
  lat: number;
  lon: number;
  genDepth: number;
  parentKeys: string[];
  parentNames: string[];
  fatherName?: string;
  motherName?: string;
}

// === DB-TEST-DATA (ta bort eller sätt ENABLE_TEST_FALLBACK = false när du kopplar skarpt mot databasen) ===
const ENABLE_TEST_FALLBACK = true;

const FALLBACK_PLACES: Record<string, { name: string; lat: number; lon: number }> = {
  borlange: { name: "Borlänge", lat: 60.4858, lon: 15.437 },
  borlänge: { name: "Borlänge", lat: 60.4858, lon: 15.437 },
  alvdalen: { name: "Älvdalen", lat: 61.2255, lon: 14.0414 },
  älvdalen: { name: "Älvdalen", lat: 61.2255, lon: 14.0414 },
  dalarna: { name: "Dalarna", lat: 60.6065, lon: 15.6355 },
  falun: { name: "Falun", lat: 60.6065, lon: 15.6355 },
  mora: { name: "Mora", lat: 61.0067, lon: 14.5359 },
  stockholm: { name: "Stockholm", lat: 59.3293, lon: 18.0686 },
  sollentuna: { name: "Sollentuna", lat: 59.428, lon: 17.9506 },
  uppsala: { name: "Uppsala", lat: 59.8586, lon: 17.6389 },
  gavle: { name: "Gävle", lat: 60.6749, lon: 17.1413 },
  gävle: { name: "Gävle", lat: 60.6749, lon: 17.1413 },
  sundsvall: { name: "Sundsvall", lat: 62.3908, lon: 17.3069 },
  goteborg: { name: "Göteborg", lat: 57.7089, lon: 11.9746 },
  göteborg: { name: "Göteborg", lat: 57.7089, lon: 11.9746 },
  malmo: { name: "Malmö", lat: 55.605, lon: 13.0038 },
  malmö: { name: "Malmö", lat: 55.605, lon: 13.0038 },
};

const DEMO_TEST_NODES: ChainNode[] = [
  {
    id: "demo-1",
    pKey: "demo-anne",
    pName: "Anne Backans-Larsson",
    treeName: "Hedberg-grenen",
    year: 1962,
    endYear: 1962,
    kind: "händelse",
    isMoveStep: false,
    label: "Född",
    toPlaceName: "Borlänge",
    placeKey: "borlange",
    placeName: "Borlänge",
    detailText: "Stora Tuna församling, Kopparbergs län",
    lat: 60.4858,
    lon: 15.437,
    genDepth: 0,
    parentKeys: [],
    parentNames: ["Anders Backans", "Karin Larsson"],
    fatherName: "Anders Backans",
    motherName: "Karin Larsson",
  },
  {
    id: "demo-2",
    pKey: "demo-anne",
    pName: "Anne Backans-Larsson",
    treeName: "Hedberg-grenen",
    year: 1968,
    endYear: 1974,
    kind: "flytt",
    isMoveStep: true,
    prevNodeId: "demo-1",
    label: "Boende",
    address: "Kvarnsvedsvägen 12",
    fromPlaceName: "Borlänge",
    toPlaceName: "Falun",
    placeKey: "falun",
    placeName: "Falun",
    detailText: "Kvarnsvedsvägen 12, Falun",
    lat: 60.6065,
    lon: 15.6355,
    genDepth: 0,
    parentKeys: [],
    parentNames: ["Anders Backans", "Karin Larsson"],
    fatherName: "Anders Backans",
    motherName: "Karin Larsson",
  },
  {
    id: "demo-3",
    pKey: "demo-erik",
    pName: "Erik Backans-Larsson",
    treeName: "Hedberg-grenen",
    year: 1920,
    endYear: 1935,
    kind: "flytt",
    isMoveStep: false,
    label: "Boende",
    address: "Bruksgatan 4",
    toPlaceName: "Mora",
    placeKey: "mora",
    placeName: "Mora",
    detailText: "Bruksgatan 4, Mora",
    lat: 61.0067,
    lon: 14.5359,
    genDepth: 0,
    parentKeys: [],
    parentNames: [],
  },
];
// === SLUT PÅ DB-TEST-DATA ===

function isIgnoredEventType(typ?: string): boolean {
  const t = (typ || "").toLowerCase();
  return t.includes("dna") || t.includes("match");
}

function parseYr(s?: string): number | null {
  if (!s) return null;
  const m = String(s).match(/\b(1[5-9]\d\d|20\d\d)\b/);
  return m ? Number(m[1]) : null;
}

function getBirthYear(r: AktRecord): number | null {
  const raw = r as unknown as Record<string, unknown>;
  for (const k of ["fodelseAr", "foddAr", "fodelsear", "foddar", "fodelseDatum", "fodd"]) {
    const y = parseYr(typeof raw[k] === "string" ? (raw[k] as string) : undefined);
    if (y !== null) return y;
  }
  for (const ev of r.handelser || []) {
    if (isIgnoredEventType(ev.typ)) continue;
    const t = (ev.typ || "").toLowerCase();
    if (t.includes("född") || t.includes("fodd") || t.includes("dop")) {
      const y = parseYr(ev.datum);
      if (y !== null) return y;
    }
  }
  return null;
}

function parsePt(s?: string): { lat: number; lon: number } | null {
  if (!s) return null;
  const p = s.split(/[,;\s]+/).map(Number);
  if (
    p.length >= 2 &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1]) &&
    Math.abs(p[0]) <= 90 &&
    Math.abs(p[1]) <= 180
  ) {
    return { lat: p[0], lon: p[1] };
  }
  return null;
}

function hashCoordOffset(seed: string): { dLat: number; dLon: number } {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) | 0;
  }
  const dLat = ((Math.abs(h) % 100) / 100 - 0.5) * 0.25;
  const dLon = ((Math.abs(h >> 7) % 100) / 100 - 0.5) * 0.35;
  return { dLat, dLon };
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

  if (ENABLE_TEST_FALLBACK) {
    for (const [key, fbPlace] of Object.entries(FALLBACK_PLACES)) {
      if (tl && (tl === key || tl.includes(key))) {
        return { key, name: t || fbPlace.name, lat: fbPlace.lat, lon: fbPlace.lon };
      }
    }

    if (t) {
      const off = hashCoordOffset(tl);
      return {
        key: tl,
        name: t,
        lat: 60.5 + off.dLat,
        lon: 15.8 + off.dLon,
      };
    }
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

function formatLocationPhrase(placeOrAddress: string): string {
  const clean = placeOrAddress.trim();
  if (!clean) return "okänd plats";
  const low = clean.toLowerCase();
  const usesPa =
    /\b\d+\b/.test(clean) ||
    low.includes("gatan") ||
    low.includes("vägen") ||
    low.includes("torget") ||
    low.includes("gården") ||
    low.includes("bruket") ||
    low.includes("torpet") ||
    low.includes("byn");
  return usesPa ? `på ${clean}` : `i ${clean}`;
}

function formatParentsText(node: ChainNode): string {
  const f = node.fatherName?.trim();
  const m = node.motherName?.trim();
  if (f && m) return `Far var ${f} och mor var ${m}`;
  if (f) return `Far var ${f}`;
  if (m) return `Mor var ${m}`;
  if (node.parentNames.length > 0) return `Föräldrar: ${node.parentNames.join(" och ")}`;
  return "";
}

function buildStoryLine(node: ChainNode): string {
  const lowLabel = node.label.trim().toLowerCase();
  const placeText = node.placeName.trim();
  const parentsNote = formatParentsText(node);

  if (lowLabel.includes("född") || lowLabel === "föd" || lowLabel === "födelse") {
    const birthPart = placeText
      ? `${node.year} föds ${node.pName} ${formatLocationPhrase(placeText)}.`
      : `${node.year} föds ${node.pName}.`;
    return parentsNote ? `${birthPart} ${parentsNote}.` : birthPart;
  }

  if (node.kind === "flytt" || lowLabel.includes("boende") || lowLabel.includes("flytt")) {
    if (node.fromPlaceName && node.fromPlaceName.toLowerCase() !== placeText.toLowerCase() && placeText) {
      return `${node.year} så flyttar ${node.pName} från ${node.fromPlaceName} till ${placeText}.`;
    }
    const target = node.address ? `${node.address}${placeText ? `, ${placeText}` : ""}` : placeText;
    return target
      ? `${node.year} så bor ${node.pName} ${formatLocationPhrase(target)}.`
      : `${node.year} så flyttar ${node.pName}.`;
  }

  if (lowLabel.includes("död") || lowLabel.includes("avliden")) {
    return placeText
      ? `${node.year} avlider ${node.pName} ${formatLocationPhrase(placeText)}.`
      : `${node.year} avlider ${node.pName}.`;
  }

  if (lowLabel.includes("vigsel") || lowLabel.includes("gift")) {
    return placeText
      ? `${node.year} gifter sig ${node.pName} ${formatLocationPhrase(placeText)}.`
      : `${node.year} gifter sig ${node.pName}.`;
  }

  return placeText
    ? `${node.year} händer det för ${node.pName} (${node.label}) ${formatLocationPhrase(placeText)}.`
    : `${node.year} händer det för ${node.pName} (${node.label}).`;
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
    const names: string[] = [];
    const seen = new Set<string>();
    const add = (n?: string) => {
      const t = (n || "").trim();
      if (t && !seen.has(t)) {
        seen.add(t);
        names.push(t);
      }
    };
    for (const sc of scenarios) add(sc.name);
    for (const r of records) add(r.tradNamn);
    if (names.length === 0) {
      for (const st of initialStories) add(st.name);
    }
    return names;
  }, [scenarios, records, initialStories]);

  const [selectedTree, setSelectedTree] = useState<string>("");
  const [selectedPersonKeys, setSelectedPersonKeys] = useState<string[]>([]);
  const [personPickerOpen, setPersonPickerOpen] = useState<boolean>(false);
  const [personFilterText, setPersonFilterText] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [useDemoJourney, setUseDemoJourney] = useState<boolean>(false);
  const [zoomMode, setZoomMode] = useState<"tight" | "wide">("wide");
  const [stepIdx, setStepIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  // Hastigheter: 12s (12000), 6s (6000), 3s (3000)
  const [speed, setSpeed] = useState<number>(12000);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const leafletRef = useRef<typeof LType | null>(null);
  const mapInstanceRef = useRef<LType.Map | null>(null);
  const layerGroupRef = useRef<LType.LayerGroup | null>(null);
  const animLayerGroupRef = useRef<LType.LayerGroup | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const hasFittedRef = useRef<boolean>(false);
  const playTimerRef = useRef<number | null>(null);

  const filmMode = isFullscreen;

  const clearPlayTimer = useCallback(() => {
    if (playTimerRef.current !== null) {
      window.clearTimeout(playTimerRef.current);
      playTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPlayTimer();
      if (animFrameRef.current !== null) {
        window.cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [clearPlayTimer]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPersonPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const activeScenario = useMemo(
    () => scenarios.find((sc) => sc.name === selectedTree) ?? null,
    [scenarios, selectedTree]
  );

  const personNameByKey = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of records) {
      m.set(pKey(r), pName(r));
    }
    return m;
  }, [records]);

  const parentMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    const addLink = (parentK: string, childK: string) => {
      if (!parentK || !childK || parentK === childK) return;
      if (!map.has(childK)) map.set(childK, new Set());
      map.get(childK)!.add(parentK);
    };

    const byId = new Map<string, string>();
    const byName = new Map<string, string>();
    for (const r of records) {
      const k = pKey(r);
      byId.set(k, k);
      if (r.personId) byId.set(r.personId, k);
      byId.set(String(r.id), k);
      byName.set(pName(r).toLowerCase(), k);
    }

    const relevantScenarios = activeScenario ? [activeScenario] : scenarios;
    for (const sc of relevantScenarios) {
      const nodeToPerson = new Map<string, string>();
      for (const nd of sc.nodes_json || []) {
        const rawNd = nd as Record<string, unknown>;
        const nodeId = String(rawNd.id || "");
        const matched =
          (rawNd.personId && byId.get(String(rawNd.personId))) ||
          (nd.name && byName.get(nd.name.trim().toLowerCase()));
        if (nodeId && matched) {
          nodeToPerson.set(nodeId, matched);
        }
      }
      const edges =
        (sc as unknown as { edges_json?: Array<Record<string, unknown>> }).edges_json || [];
      for (const ed of edges) {
        const src = String(ed.source || ed.from || "");
        const tgt = String(ed.target || ed.to || "");
        const pSrc = nodeToPerson.get(src) || byId.get(src);
        const pTgt = nodeToPerson.get(tgt) || byId.get(tgt);
        if (pSrc && pTgt) {
          addLink(pSrc, pTgt);
        }
      }
    }

    for (const r of records) {
      const k = pKey(r);
      const raw = r as unknown as Record<string, unknown>;
      for (const field of ["farId", "morId", "parentId", "fatherId", "motherId"]) {
        const val = raw[field];
        if (typeof val === "string" && val.trim()) {
          const pk = byId.get(val.trim()) || byName.get(val.trim().toLowerCase());
          if (pk) addLink(pk, k);
        }
      }
      if (Array.isArray(raw.parentIds)) {
        for (const pid of raw.parentIds) {
          const pk = byId.get(String(pid)) || byName.get(String(pid).toLowerCase());
          if (pk) addLink(pk, k);
        }
      }
    }

    return map;
  }, [records, scenarios, activeScenario]);

  const availablePeople = useMemo(() => {
    const scenarioNames = new Set(
      (activeScenario?.nodes_json || [])
        .map((nd) => (nd.name || "").trim().toLowerCase())
        .filter(Boolean)
    );
    const sel = selectedTree.trim().toLowerCase();

    return records
      .filter((r) => {
        if (!sel) return true;
        const nm = pName(r).toLowerCase();
        const tr = (r.tradNamn || "").trim().toLowerCase();
        return tr === sel || (scenarioNames.size > 0 && scenarioNames.has(nm));
      })
      .map((r) => ({
        key: pKey(r),
        name: pName(r),
        tree: (r.tradNamn || "").trim(),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "sv"));
  }, [records, selectedTree, activeScenario]);

  const togglePersonSelection = useCallback(
    (key: string) => {
      clearPlayTimer();
      setUseDemoJourney(false);
      setIsPlaying(false);
      setStepIdx(0);
      hasFittedRef.current = false;
      setSelectedPersonKeys((prev) =>
        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
      );
    },
    [clearPlayTimer]
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const selectedSet = new Set(selectedPersonKeys);
    const scenarioNames = new Set(
      (activeScenario?.nodes_json || [])
        .map((nd) => (nd.name || "").trim().toLowerCase())
        .filter(Boolean)
    );

    return records.filter((r) => {
      const k = pKey(r);
      const nm = pName(r).toLowerCase();
      const tr = (r.tradNamn || "").trim().toLowerCase();
      const sel = selectedTree.trim().toLowerCase();

      if (selectedSet.size > 0) {
        if (!selectedSet.has(k)) return false;
      } else if (sel) {
        const directTreeMatch = tr === sel;
        const scenarioNodeMatch = scenarioNames.size > 0 && scenarioNames.has(nm);
        if (!directTreeMatch && !scenarioNodeMatch) return false;
      }

      if (!q) return true;
      const placeMatch =
        (r.handelser || []).some(
          (ev) =>
            !isIgnoredEventType(ev.typ) &&
            ((ev.ort || "").toLowerCase().includes(q) || (ev.typ || "").toLowerCase().includes(q))
        ) ||
        (r.bostader || []).some(
          (b) => (b.ort || "").toLowerCase().includes(q) || (b.adress || "").toLowerCase().includes(q)
        );
      return nm.includes(q) || tr.includes(q) || placeMatch;
    });
  }, [records, selectedTree, activeScenario, selectedPersonKeys, searchQuery]);

  const nodes = useMemo(() => {
    if (useDemoJourney && ENABLE_TEST_FALLBACK) {
      return [...DEMO_TEST_NODES].sort(
        (a, b) => a.genDepth - b.genDepth || a.year - b.year || a.pName.localeCompare(b.pName, "sv")
      );
    }

    const includedKeys = new Set(filteredRecords.map((r) => pKey(r)));
    const depthMemo = new Map<string, number>();

    const getDepth = (k: string, visiting = new Set<string>()): number => {
      if (depthMemo.has(k)) return depthMemo.get(k)!;
      if (visiting.has(k)) return 0;
      visiting.add(k);
      const parents = Array.from(parentMap.get(k) || []).filter((pk) => includedKeys.has(pk));
      const d = parents.length === 0 ? 0 : Math.max(...parents.map((pk) => getDepth(pk, visiting))) + 1;
      visiting.delete(k);
      depthMemo.set(k, d);
      return d;
    };

    const list: ChainNode[] = [];

    for (const r of filteredRecords) {
      const k = pKey(r);
      const nm = pName(r);
      const tr = (r.tradNamn || "").trim() || selectedTree || "";
      const genDepth = getDepth(k);
      const parentKeys = Array.from(parentMap.get(k) || []).filter((pk) => includedKeys.has(pk));
      const parentNames = parentKeys.map((pk) => personNameByKey.get(pk) || pk);

      const rawRec = r as unknown as Record<string, unknown>;
      const pickParentLabel = (keys: string[]) => {
        for (const fk of keys) {
          const val = rawRec[fk];
          if (typeof val === "string" && val.trim()) {
            return personNameByKey.get(val.trim()) || val.trim();
          }
        }
        return undefined;
      };
      const fatherName = pickParentLabel(["far", "fader", "farNamn", "faderNamn", "farId", "fatherId"]);
      const motherName = pickParentLabel(["mor", "moder", "morNamn", "moderNamn", "morId", "motherId"]);
      const combinedParents = Array.from(
        new Set([...parentNames, ...(fatherName ? [fatherName] : []), ...(motherName ? [motherName] : [])])
      );

      const birthYr = getBirthYear(r);
      const recPlaceStr = String(
        rawRec.ort || rawRec.lan || rawRec.län || rawRec.forsamling || ""
      ).trim();

      const personCandidates: Array<{
        id: string;
        year: number;
        endYear: number;
        kind: "händelse" | "flytt";
        label: string;
        address?: string;
        fromPlaceName?: string;
        toPlaceName: string;
        placeKey: string;
        placeName: string;
        detailText: string;
        lat: number;
        lon: number;
      }> = [];

      for (const ev of r.handelser || []) {
        if (isIgnoredEventType(ev.typ)) continue;
        const yr = parseYr(ev.datum) ?? birthYr;
        if (yr === null) continue;
        const rawEv = ev as unknown as Record<string, unknown>;
        const detailStr = [ev.ort, rawEv.forsamling, rawEv.lan, rawEv.län, rawEv.notering]
          .filter((x) => typeof x === "string" && x.trim())
          .join(", ");
        const pl = resolvePlace(ev.ort || detailStr || recPlaceStr, places);
        if (!pl) continue;
        personCandidates.push({
          id: `e-${k}-${ev.id}`,
          year: yr,
          endYear: yr,
          kind: "händelse",
          label: ev.typ || "Händelse",
          toPlaceName: pl.name,
          placeKey: pl.key,
          placeName: pl.name,
          detailText: detailStr || pl.name,
          lat: pl.lat,
          lon: pl.lon,
        });
      }

      for (const b of r.bostader || []) {
        const sY = parseYr(b.franAr) ?? birthYr;
        const eY = parseYr(b.tillAr) ?? sY;
        if (sY === null || eY === null) continue;
        const rawB = b as unknown as Record<string, unknown>;
        const fromRaw = String(rawB.franOrt || rawB.fran || "").trim();
        const fromResolved = fromRaw ? resolvePlace(fromRaw, places) : null;
        const detailStr = [b.adress, b.forsamling, b.ort, rawB.lan, rawB.län]
          .filter((x) => typeof x === "string" && x.trim())
          .join(", ");
        const pl = resolvePlace(
          b.ort || b.forsamling || b.adress || recPlaceStr,
          places,
          b.koordinater
        );
        if (!pl) continue;
        personCandidates.push({
          id: `b-${k}-${b.id}`,
          year: sY,
          endYear: Math.max(sY, eY),
          kind: "flytt",
          label: "Boende",
          address: b.adress?.trim() || undefined,
          fromPlaceName: fromResolved?.name || (fromRaw || undefined),
          toPlaceName: pl.name,
          placeKey: pl.key,
          placeName: pl.name,
          detailText: detailStr || pl.name,
          lat: pl.lat,
          lon: pl.lon,
        });
      }

      if (personCandidates.length === 0 && birthYr !== null && recPlaceStr) {
        const pl = resolvePlace(recPlaceStr, places);
        if (pl) {
          personCandidates.push({
            id: `f-${k}`,
            year: birthYr,
            endYear: birthYr,
            kind: "händelse",
            label: "Född",
            toPlaceName: pl.name,
            placeKey: pl.key,
            placeName: pl.name,
            detailText: recPlaceStr,
            lat: pl.lat,
            lon: pl.lon,
          });
        }
      }

      personCandidates.sort((a, b) => a.year - b.year);
      for (let i = 0; i < personCandidates.length; i++) {
        const c = personCandidates[i];
        const prev = i > 0 ? personCandidates[i - 1] : null;
        const movedPlace =
          prev &&
          (Math.abs(prev.lat - c.lat) > 0.002 ||
            Math.abs(prev.lon - c.lon) > 0.002 ||
            prev.placeName.trim().toLowerCase() !== c.placeName.trim().toLowerCase());
        const isMoveStep = Boolean(prev && (c.kind === "flytt" || movedPlace));
        const inferredFrom =
          c.fromPlaceName || (isMoveStep && prev ? prev.placeName : undefined);

        list.push({
          ...c,
          pKey: k,
          pName: nm,
          treeName: tr,
          isMoveStep,
          prevNodeId: isMoveStep && prev ? prev.id : undefined,
          fromPlaceName: inferredFrom,
          genDepth,
          parentKeys,
          parentNames: combinedParents,
          fatherName,
          motherName,
        });
      }
    }

    list.sort(
      (a, b) =>
        a.genDepth - b.genDepth ||
        a.year - b.year ||
        a.pName.localeCompare(b.pName, "sv")
    );
    return list;
  }, [useDemoJourney, filteredRecords, places, selectedTree, parentMap, personNameByKey]);

  const safeStepIdx = nodes.length === 0 ? 0 : Math.min(stepIdx, nodes.length - 1);
  const currentNode = nodes[safeStepIdx] ?? null;

  const lockToStep = useCallback(
    (targetIdx: number) => {
      clearPlayTimer();
      setIsPlaying(false);
      if (!nodes.length) {
        setStepIdx(0);
        return;
      }
      const clamped = Math.max(0, Math.min(targetIdx, nodes.length - 1));
      setStepIdx(clamped);
    },
    [clearPlayTimer, nodes.length]
  );

  const goNext = useCallback(() => {
    lockToStep(safeStepIdx + 1);
  }, [lockToStep, safeStepIdx]);

  const goPrev = useCallback(() => {
    lockToStep(safeStepIdx - 1);
  }, [lockToStep, safeStepIdx]);

  const togglePlay = useCallback(() => {
    if (!nodes.length) return;
    if (isPlaying) {
      clearPlayTimer();
      setIsPlaying(false);
    } else {
      if (safeStepIdx >= nodes.length - 1) {
        setStepIdx(0);
      }
      setIsPlaying(true);
    }
  }, [nodes.length, isPlaying, clearPlayTimer, safeStepIdx]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isInput) return;

      if (e.code === "Space" || e.key === " ") {
        e.preventDefault();
        if (target && typeof target.blur === "function") target.blur();
        togglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (target && typeof target.blur === "function") target.blur();
        goPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (target && typeof target.blur === "function") target.blur();
        goNext();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [togglePlay, goPrev, goNext]);

  useEffect(() => {
    clearPlayTimer();
    if (!isPlaying || !nodes.length) return;

    playTimerRef.current = window.setTimeout(() => {
      setStepIdx((cur) => {
        const activeCur = Math.min(cur, nodes.length - 1);
        if (activeCur + 1 >= nodes.length) {
          setIsPlaying(false);
          return activeCur;
        }
        return activeCur + 1;
      });
    }, speed);

    return () => clearPlayTimer();
  }, [isPlaying, safeStepIdx, speed, nodes.length, clearPlayTimer]);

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
      const animGroup = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
      layerGroupRef.current = group;
      animLayerGroupRef.current = animGroup;
    })();
    return () => {
      cancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        layerGroupRef.current = null;
        animLayerGroupRef.current = null;
        hasFittedRef.current = false;
      }
    };
  }, []);

  const spreadLayoutById = useMemo(() => {
    const directions: Array<"top" | "bottom" | "left" | "right"> = [
      "top",
      "bottom",
      "right",
      "left",
    ];
    const map = new Map<
      string,
      { coord: [number, number]; dir: "top" | "bottom" | "left" | "right" }
    >();
    const bucket = new Map<string, ChainNode[]>();

    for (const n of nodes) {
      const key = `${n.lat.toFixed(2)},${n.lon.toFixed(2)}`;
      const arr = bucket.get(key) || [];
      arr.push(n);
      bucket.set(key, arr);
    }

    for (const groupNodes of bucket.values()) {
      const uniquePeople = Array.from(new Set(groupNodes.map((g) => g.pKey)));
      if (uniquePeople.length <= 1) {
        groupNodes.forEach((n, idx) => {
          map.set(n.id, {
            coord: [n.lat, n.lon],
            dir: directions[idx % directions.length],
          });
        });
        continue;
      }

      const personSlot = new Map<string, number>();
      uniquePeople.forEach((pk, idx) => personSlot.set(pk, idx));
      const radius = 0.085;

      for (const n of groupNodes) {
        const slot = personSlot.get(n.pKey) || 0;
        const angle = (2 * Math.PI * slot) / uniquePeople.length;
        map.set(n.id, {
          coord: [n.lat + Math.sin(angle) * radius, n.lon + Math.cos(angle) * radius * 1.4],
          dir: directions[slot % directions.length],
        });
      }
    }
    return map;
  }, [nodes]);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapInstanceRef.current;
    const group = layerGroupRef.current;
    const animGroup = animLayerGroupRef.current;
    if (!L || !map || !group || !animGroup) return;

    if (animFrameRef.current !== null) {
      window.cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    group.clearLayers();
    animGroup.clearLayers();

    const bounds: [number, number][] = [];
    const activeSlice = nodes.slice(0, safeStepIdx + 1);
    const nodeById = new Map<string, ChainNode>();
    for (const n of nodes) nodeById.set(n.id, n);

    const byP = new Map<string, ChainNode[]>();
    for (const n of activeSlice) {
      const arr = byP.get(n.pKey) || [];
      arr.push(n);
      byP.set(n.pKey, arr);
    }

    const colors = ["#2563eb", "#0d9488", "#9333ea", "#d97706", "#db2777"];
    const personColorMap = new Map<string, string>();
    let idxP = 0;
    for (const pK of byP.keys()) {
      personColorMap.set(pK, colors[idxP % colors.length]);
      idxP += 1;
    }

    const animatedSegments: Array<{
      from: [number, number];
      to: [number, number];
      color: string;
      dashArray?: string;
      weight: number;
    }> = [];

    for (const [childKey, childNodes] of byP.entries()) {
      const firstChildNode = childNodes[0];
      if (!firstChildNode) continue;
      for (const pk of firstChildNode.parentKeys) {
        const parentNodes = byP.get(pk);
        if (parentNodes && parentNodes.length > 0) {
          const lastParentNode = parentNodes[parentNodes.length - 1];
          const fromPt: [number, number] =
            spreadLayoutById.get(lastParentNode.id)?.coord || [lastParentNode.lat, lastParentNode.lon];
          const toPt: [number, number] =
            spreadLayoutById.get(firstChildNode.id)?.coord || [firstChildNode.lat, firstChildNode.lon];
          const dist = Math.hypot(toPt[0] - fromPt[0], toPt[1] - fromPt[1]);
          if (dist < 0.01) continue;

          const isNewest = currentNode?.pKey === childKey && firstChildNode.id === currentNode?.id;
          if (isNewest) {
            animatedSegments.push({ from: fromPt, to: toPt, color: "#111827", weight: 2.5 });
          } else {
            L.polyline([fromPt, toPt], {
              color: "#111827",
              weight: 2.5,
              opacity: 0.72,
            }).addTo(group);
          }
        }
      }
    }

    for (let i = 0; i < activeSlice.length; i++) {
      const curStep = activeSlice[i];
      if (!curStep.isMoveStep || !curStep.prevNodeId) continue;
      const prevStep = nodeById.get(curStep.prevNodeId);
      if (!prevStep) continue;

      const p1 = spreadLayoutById.get(prevStep.id)?.coord || [prevStep.lat, prevStep.lon];
      const p2 = spreadLayoutById.get(curStep.id)?.coord || [curStep.lat, curStep.lon];
      const dist = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      if (dist < 0.01) continue;

      const col = personColorMap.get(curStep.pKey) || "#2563eb";
      const isLatestStep = i === activeSlice.length - 1;

      if (isLatestStep) {
        animatedSegments.push({
          from: p1,
          to: p2,
          color: col,
          dashArray: "6, 8",
          weight: 3,
        });
      } else {
        L.polyline([p1, p2], {
          color: col,
          weight: 3,
          opacity: 0.85,
          dashArray: "6, 8",
        }).addTo(group);
      }
    }

    for (const [pK, pNodes] of byP.entries()) {
      const col = personColorMap.get(pK) || "#2563eb";
      for (const n of pNodes) {
        const layout = spreadLayoutById.get(n.id);
        const pt = layout?.coord || [n.lat, n.lon];
        const dir = layout?.dir || "top";
        bounds.push(pt);
        const isCurrent = currentNode?.id === n.id;

        if (isCurrent) {
          const radarIcon = L.divIcon({
            className: "mp-radar-marker",
            html: `<span class="mp-radar-ring" style="border-color:${col}"></span><span class="mp-radar-ring mp-radar-ring-delayed" style="border-color:${col}"></span>`,
            iconSize: [36, 36],
            iconAnchor: [18, 18],
          });
          L.marker(pt, { icon: radarIcon, interactive: false }).addTo(group);
        }

        const mk = L.circleMarker(pt, {
          radius: isCurrent ? 9 : 6,
          color: isCurrent ? "#111827" : col,
          weight: isCurrent ? 3 : 2,
          fillColor: col,
          fillOpacity: 0.92,
        });

        const badgeText = isCurrent ? `${n.pName} (${n.year})` : n.pName;
        mk.bindTooltip(badgeText, {
          permanent: true,
          direction: dir,
          offset: dir === "top" ? [0, -8] : dir === "bottom" ? [0, 8] : [0, 0],
          className: "mp-pin-label",
        });

        mk.on("click", () => {
          const idx = nodes.findIndex((item) => item.id === n.id);
          if (idx >= 0) {
            lockToStep(idx);
          }
        });
        mk.addTo(group);
      }
    }

    if (animatedSegments.length > 0) {
      const durationMs = Math.min(2000, Math.max(800, Math.round(speed * 0.2)));
      const startTime = performance.now();

      const drawFrame = (now: number) => {
        const progress = Math.min(1, (now - startTime) / durationMs);
        animGroup.clearLayers();

        for (const seg of animatedSegments) {
          const curLat = seg.from[0] + (seg.to[0] - seg.from[0]) * progress;
          const curLon = seg.from[1] + (seg.to[1] - seg.from[1]) * progress;
          L.polyline([seg.from, [curLat, curLon]], {
            color: seg.color,
            weight: seg.weight,
            opacity: 0.95,
            dashArray: seg.dashArray,
          }).addTo(animGroup);
        }

        if (progress < 1) {
          animFrameRef.current = window.requestAnimationFrame(drawFrame);
        }
      };

      animFrameRef.current = window.requestAnimationFrame(drawFrame);
    }

    const focusZoom = zoomMode === "tight" ? 10 : 6;
    const fitMaxZoom = zoomMode === "tight" ? 10 : 6;
    const focusPt = currentNode
      ? spreadLayoutById.get(currentNode.id)?.coord || [currentNode.lat, currentNode.lon]
      : null;

    if (focusPt && Number.isFinite(focusPt[0]) && Number.isFinite(focusPt[1])) {
      const panDuration = Math.min(2.5, Math.max(1.0, (speed / 1000) * 0.18));
      map.flyTo(focusPt, focusZoom, { duration: panDuration });
    } else if (bounds.length > 0 && !hasFittedRef.current) {
      hasFittedRef.current = true;
      map.fitBounds(L.latLngBounds(bounds), { padding: [45, 45], maxZoom: fitMaxZoom });
    }
  }, [nodes, safeStepIdx, currentNode, zoomMode, speed, spreadLayoutById, lockToStep]);

  const visiblePickerPeople = useMemo(() => {
    const q = personFilterText.trim().toLowerCase();
    if (!q) return availablePeople;
    return availablePeople.filter(
      (p) => p.name.toLowerCase().includes(q) || p.tree.toLowerCase().includes(q)
    );
  }, [availablePeople, personFilterText]);

  const selectionSummary = useMemo(() => {
    if (useDemoJourney) return "Test-släktresa";
    if (selectedPersonKeys.length > 0 && selectedTree) {
      return `${selectedTree} (${selectedPersonKeys.length} valda)`;
    }
    if (selectedPersonKeys.length > 0) {
      return `${selectedPersonKeys.length} valda personer`;
    }
    return selectedTree || projectName || "";
  }, [useDemoJourney, selectedPersonKeys.length, selectedTree, projectName]);

  return (
    <>
      <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
      <style>{`
        .leaflet-tooltip.mp-pin-label {
          background: rgba(255, 255, 255, 0.95);
          color: #111827;
          border: 1px solid #d1d5db;
          border-radius: 5px;
          padding: 2px 7px;
          font-size: 11px;
          font-weight: 600;
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16);
          white-space: nowrap;
        }
        .mp-radar-marker {
          background: transparent;
          border: none;
        }
        .mp-radar-ring {
          position: absolute;
          left: 50%;
          top: 50%;
          width: 14px;
          height: 14px;
          margin-left: -7px;
          margin-top: -7px;
          border: 2px solid #2563eb;
          border-radius: 9999px;
          opacity: 0.9;
          animation: mp-radar-pulse 1.8s ease-out infinite;
          pointer-events: none;
        }
        .mp-radar-ring-delayed {
          animation-delay: 0.9s;
        }
        @keyframes mp-radar-pulse {
          0% {
            transform: scale(0.8);
            opacity: 0.9;
          }
          100% {
            transform: scale(2.6);
            opacity: 0;
          }
        }
        .mp-story-light {
          background: #ffffff;
          color: #111827;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          padding: 18px 22px;
          display: flex;
          flex-direction: column;
          gap: 6px;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05);
        }
        .mp-story-main {
          margin: 0;
          font-size: 20px;
          line-height: 1.5;
          font-weight: 600;
          color: #111827;
        }
        .mp-story-sub {
          margin: 0;
          font-size: 15px;
          line-height: 1.5;
          color: #374151;
        }
        .mp-dock-head-locked {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          min-height: 44px;
        }
        .mp-dock-controls {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-shrink: 0;
        }
        .mp-dock-controls .mp-tb-btn {
          position: relative;
          min-width: 96px;
          height: 34px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          white-space: nowrap;
          transform: none !important;
          transition: background-color 120ms ease, border-color 120ms ease;
        }
        .mp-btn-radar-active {
          box-shadow: 0 0 0 0 rgba(17, 24, 39, 0.45);
          animation: mp-btn-echo 1.6s infinite;
        }
        @keyframes mp-btn-echo {
          0% {
            box-shadow: 0 0 0 0 rgba(17, 24, 39, 0.45);
          }
          70% {
            box-shadow: 0 0 0 8px rgba(17, 24, 39, 0);
          }
          100% {
            box-shadow: 0 0 0 0 rgba(17, 24, 39, 0);
          }
        }
      `}</style>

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
                aria-label="Välj hypotes eller träd"
                onChange={(e) => {
                  clearPlayTimer();
                  setUseDemoJourney(false);
                  setIsPlaying(false);
                  setSelectedTree(e.target.value);
                  setSelectedPersonKeys([]);
                  setStepIdx(0);
                  hasFittedRef.current = false;
                }}
              >
                <option value="">Välj hypotes / träd...</option>
                {treeList.map((tr) => (
                  <option key={tr} value={tr}>
                    {tr}
                  </option>
                ))}
              </select>

              <div ref={pickerRef} style={{ position: "relative" }}>
                <button
                  type="button"
                  className="mp-tb-btn"
                  onClick={() => setPersonPickerOpen((o) => !o)}
                  style={{
                    background: selectedPersonKeys.length > 0 ? "#eff6ff" : undefined,
                    borderColor: selectedPersonKeys.length > 0 ? "#2563eb" : undefined,
                  }}
                >
                  <span>
                    {selectedPersonKeys.length > 0
                      ? `Personer (${selectedPersonKeys.length})`
                      : "Välj personer..."}
                  </span>
                </button>

                {personPickerOpen && (
                  <div
                    style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      left: 0,
                      zIndex: 1000,
                      width: "260px",
                      maxHeight: "320px",
                      background: "#fff",
                      border: "1px solid #d1d5db",
                      borderRadius: "8px",
                      boxShadow: "0 10px 25px rgba(0,0,0,0.15)",
                      display: "flex",
                      flexDirection: "column",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        padding: "8px",
                        borderBottom: "1px solid #e5e7eb",
                        display: "flex",
                        gap: "6px",
                        alignItems: "center",
                      }}
                    >
                      <input
                        type="text"
                        value={personFilterText}
                        onChange={(e) => setPersonFilterText(e.target.value)}
                        placeholder="Filtrera person..."
                        style={{
                          flex: 1,
                          padding: "4px 8px",
                          fontSize: "12px",
                          border: "1px solid #d1d5db",
                          borderRadius: "4px",
                        }}
                      />
                      {selectedPersonKeys.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            clearPlayTimer();
                            setIsPlaying(false);
                            setSelectedPersonKeys([]);
                            setStepIdx(0);
                            hasFittedRef.current = false;
                          }}
                          style={{
                            fontSize: "11px",
                            color: "#dc2626",
                            background: "none",
                            border: "none",
                            cursor: "pointer",
                            padding: "2px 4px",
                          }}
                        >
                          Rensa
                        </button>
                      )}
                    </div>

                    <div style={{ overflowY: "auto", padding: "4px" }}>
                      {visiblePickerPeople.length === 0 ? (
                        <div style={{ padding: "10px", fontSize: "12px", color: "#6b7280" }}>
                          Inga personer hittades
                        </div>
                      ) : (
                        visiblePickerPeople.map((p) => {
                          const checked = selectedPersonKeys.includes(p.key);
                          return (
                            <label
                              key={p.key}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "8px",
                                padding: "6px 8px",
                                fontSize: "13px",
                                cursor: "pointer",
                                borderRadius: "4px",
                                background: checked ? "#eff6ff" : "transparent",
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => togglePersonSelection(p.key)}
                              />
                              <span
                                style={{
                                  flex: 1,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {p.name}
                              </span>
                              {!selectedTree && p.tree && (
                                <span style={{ fontSize: "11px", color: "#6b7280" }}>{p.tree}</span>
                              )}
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {ENABLE_TEST_FALLBACK && (
                <button
                  type="button"
                  className="mp-tb-btn"
                  onClick={() => {
                    clearPlayTimer();
                    setIsPlaying(false);
                    setUseDemoJourney((prev) => {
                      const next = !prev;
                      if (next) {
                        setSelectedTree("");
                        setSelectedPersonKeys([]);
                      }
                      return next;
                    });
                    setStepIdx(0);
                    hasFittedRef.current = false;
                  }}
                  style={{
                    background: useDemoJourney ? "#fef3c7" : undefined,
                    borderColor: useDemoJourney ? "#d97706" : undefined,
                  }}
                >
                  <span>{useDemoJourney ? "Testresa: PÅ" : "Testresa"}</span>
                </button>
              )}

              <input
                type="search"
                value={searchQuery}
                placeholder="Sök..."
                aria-label="Sök"
                onChange={(e) => {
                  clearPlayTimer();
                  setUseDemoJourney(false);
                  setIsPlaying(false);
                  setSearchQuery(e.target.value);
                  setStepIdx(0);
                  hasFittedRef.current = false;
                }}
                style={{
                  width: "150px",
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
                <option value={12000}>Låg (12s)</option>
                <option value={6000}>Normal (6s)</option>
                <option value={3000}>Snabb (3s)</option>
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
                {selectionSummary}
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
        </div>

        <div className="mp-dock">
          <div className="mp-dock-head mp-dock-head-locked">
            <span className="mp-dock-label">
              {currentNode
                ? `${currentNode.year} · ${currentNode.placeName} (${safeStepIdx + 1}/${nodes.length})`
                : "Berättelse"}
            </span>
            <span className="mp-dock-spacer" />
            <div className="mp-dock-controls">
              <button
                className="mp-tb-btn"
                type="button"
                disabled={!nodes.length || safeStepIdx <= 0}
                onClick={(e) => {
                  e.currentTarget.blur();
                  goPrev();
                }}
              >
                Tillbaka
              </button>
              <button
                className={`mp-tb-btn mp-tb-primary ${isPlaying ? "mp-btn-radar-active" : ""}`}
                type="button"
                disabled={!nodes.length}
                onClick={(e) => {
                  e.currentTarget.blur();
                  togglePlay();
                }}
              >
                <span>{isPlaying ? "Stopp" : "Play"}</span>
              </button>
              <button
                className="mp-tb-btn"
                type="button"
                disabled={!nodes.length || safeStepIdx >= nodes.length - 1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  goNext();
                }}
              >
                Nästa steg
              </button>
            </div>
          </div>

          <div className="mp-dock-options">
            {!currentNode ? (
              <div className="mp-story-light">
                <p className="mp-story-main">Ingen berättelse igång än.</p>
                <p className="mp-story-sub">
                  Välj en hypotes eller ett träd, bocka i personer eller klicka Testresa.
                </p>
              </div>
            ) : (
              <div className="mp-story-light">
                <p className="mp-story-main">{buildStoryLine(currentNode)}</p>
                <p className="mp-story-sub">
                  {currentNode.detailText}
                  {currentNode.treeName ? ` · Gren/hypotes: ${currentNode.treeName}` : ""}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}