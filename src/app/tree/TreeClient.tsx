﻿"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Topbar } from "@/components/Topbar";
import { getSupabase, supabaseConfigError } from "@/lib/supabaseClient";
import type { Scenario, TreeLink, TreeNode } from "@/lib/types";

interface PersonaktItem {
  rowId?: number;
  snId?: string;
  id: number;
  label: string;
  name: string;
  cm: number;
  cmText: string;
  birth: string;
  death: string;
  place: string;
  note: string;
}

type RelationRole = "far" | "mor" | "syskon" | "barn" | "hypotes";

interface ExtendedNode extends TreeNode {
  role?: RelationRole;
  personaktId?: number;
  cmValue?: string;
  birthYear?: string;
  deathYear?: string;
  birthPlace?: string;
  otherInfo?: string;
}

interface ExtendedLink extends TreeLink {
  role?: RelationRole;
}

interface HypotheticalModel {
  id: string;
  title: string;
  prob: number;
  commonAncestorTitle: string;
  commonAncestorMeta: string;
  intermediateTitle: string;
  intermediateMeta: string;
}

const GRID_SIZE = 40;
const SNAP_SIZE = GRID_SIZE / 2;
const CARD_WIDTH = GRID_SIZE * 5;
const CARD_HEIGHT = GRID_SIZE;

const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2;
const ZOOM_STEP = 0.1;
const HIGHLIGHTED_PERSONAKT_IDS: number[] = [
  58,   // ← byt ut mot dina riktiga personakt-ID:n
  55, 
  56,
  57,
];

function parseCmValue(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(",", ".").replace(/[^0-9.]/g, "");
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function pickField(d: Record<string, unknown>, keys: string[]): string {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(d)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const k of keys) {
    const v = lowerMap.get(k.toLowerCase());
    if (typeof v === "string" && v.trim().length > 0 && v.trim() !== "—") return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  for (const subKey of ["uppgifter", "person", "akt", "data", "details", "meta"]) {
    const nested = lowerMap.get(subKey);
    if (nested && typeof nested === "object") {
      const rec = nested as Record<string, unknown>;
      for (const [k, v] of Object.entries(rec)) {
        const idx = keys.findIndex((x) => x.toLowerCase() === k.toLowerCase());
        if (idx !== -1 && typeof v === "string" && v.trim().length > 0 && v.trim() !== "—") {
          return v.trim();
        }
        if (idx !== -1 && typeof v === "number" && Number.isFinite(v)) {
          return String(v);
        }
      }
    }
  }
  return "";
}

function snapCoord(val: number): number {
  return Math.max(0, Math.round(val / SNAP_SIZE) * SNAP_SIZE);
}

function findFreeSpot(existing: Array<{ x: number; y: number }>, startX = 160, startY = 80): { x: number; y: number } {
  const padX = CARD_WIDTH + GRID_SIZE;
  const padY = CARD_HEIGHT + GRID_SIZE;
  const overlaps = (cx: number, cy: number) =>
    existing.some((n) => Math.abs(n.x - cx) < padX && Math.abs(n.y - cy) < padY);
  const baseX = snapCoord(startX);
  const baseY = snapCoord(startY);
  if (!overlaps(baseX, baseY)) return { x: baseX, y: baseY };
  for (let row = 0; row < 25; row++) {
    for (let col = 0; col < 25; col++) {
      const candX = snapCoord(baseX + col * padX);
      const candY = snapCoord(baseY + row * padY);
      if (!overlaps(candX, candY)) return { x: candX, y: candY };
    }
  }
  return { x: snapCoord(baseX + existing.length * GRID_SIZE), y: snapCoord(baseY + GRID_SIZE) };
}

function roleLabel(role?: RelationRole): string {
  if (role === "far") return "Pappa";
  if (role === "mor") return "Mamma";
  if (role === "syskon") return "Syskon";
  if (role === "barn") return "Barn";
  return "Hypotes";
}

function buildModelsForCm(cm: number): HypotheticalModel[] {
  if (!cm || cm <= 0) return [];
  const effectiveCm = cm;
  const specs = [
    {
      id: "half_2c_2c1r",
      title: "Halvsyssling / Sysslingbarn",
      mean: 118,
      sd: 60,
      commonAncestorTitle: "Hypotes: Gemensam ana (via far)",
      commonAncestorMeta: "Faderslinje",
      intermediateTitle: "Hypotes: Mellanled (far)",
      intermediateMeta: "Kopplar till matchning",
    },
    {
      id: "second_cousin",
      title: "Sysslinghypotes (via far)",
      mean: 229,
      sd: 95,
      commonAncestorTitle: "Hypotes: Gemensamt farföräldrapar",
      commonAncestorMeta: "Fars föräldrar",
      intermediateTitle: "Hypotes: Fars syskon",
      intermediateMeta: "Hypotetisk gren",
    },
    {
      id: "half_cousin_1c1r",
      title: "Halvkusin / Kusinbarn",
      mean: 433,
      sd: 140,
      commonAncestorTitle: "Hypotes: Gemensam ana (far)",
      commonAncestorMeta: "Närmare gren via far",
      intermediateTitle: "Hypotes: Mellanled (far)",
      intermediateMeta: "Hypotetisk koppling",
    },
  ];

  const scored = specs.map((s) => {
    const z = (effectiveCm - s.mean) / s.sd;
    const w = Math.max(0.01, Math.exp(-0.5 * z * z));
    return { ...s, w };
  });
  const sum = scored.reduce((a, b) => a + b.w, 0) || 1;

  return scored
    .map((s) => ({
      id: s.id,
      title: s.title,
      prob: Math.max(1, Math.round((s.w / sum) * 100)),
      commonAncestorTitle: s.commonAncestorTitle,
      commonAncestorMeta: s.commonAncestorMeta,
      intermediateTitle: s.intermediateTitle,
      intermediateMeta: s.intermediateMeta,
    }))
    .sort((a, b) => b.prob - a.prob);
}

export default function TreeClient({
  initialScenarios,
  projectName,
  initialError,
}: {
  initialScenarios: Scenario[];
  projectName: string;
  initialError: string | null;
}) {
  const [scenarios, setScenarios] = useState<Scenario[]>(initialScenarios);
  const [activeId, setActiveId] = useState<string>(initialScenarios[0]?.id ?? "");
  const [editingScenarioId, setEditingScenarioId] = useState<string | null>(null);
  const [confirmDeleteScenarioId, setConfirmDeleteScenarioId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openPlusForId, setOpenPlusForId] = useState<string | null>(null);
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [tool, setTool] = useState<"select" | "link">("select");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState("");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError);

  // Zoom
  const [zoom, setZoom] = useState(1);
  const [hoveredLink, setHoveredLink] = useState<number | null>(null);
  const zoomRef = useRef(zoom);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  const [personakterList, setPersonakterList] = useState<PersonaktItem[]>([]);

  const [cardPersonaktSearch, setCardPersonaktSearch] = useState<string>("");
  const [cardPersonaktId, setCardPersonaktId] = useState<string>("");

  const [hypSearch, setHypSearch] = useState<string>("");
  const [hypPersonaktId, setHypPersonaktId] = useState<string>("");

  const isFirstRender = useRef(true);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasInnerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (clearModalOpen) {
          setClearModalOpen(false);
          setClearConfirmText("");
        } else if (confirmDeleteScenarioId) {
          setConfirmDeleteScenarioId(null);
        } else {
          setIsFullscreen(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearModalOpen, confirmDeleteScenarioId]);

  useEffect(() => {
    let active = true;
    async function fetchPersonakter() {
      const sb = getSupabase();
      if (!sb) return;
      const { data } = await sb
        .from("potatiskord_personakter")
        .select("id, data")
        .order("id", { ascending: true });
      if (!active || !data) return;

      const items: PersonaktItem[] = data.map((row: { id: number; data: Record<string, unknown> }) => {
        const d = row.data ?? {};
        const name =
          pickField(d, ["visningsnamn", "namn", "fullName"]) ||
          [d.fnamn, d.enamn]
            .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
            .join(" ")
            .trim() ||
          `Person #${row.id}`;
        const cmRaw =
          pickField(d, ["totalCm", "delatCm", "cm", "cM", "sharedCm", "centimorgans"]) ||
          d.totalCm ||
          d.delatCm ||
          d.cm ||
          d.cM ||
          0;
        const cm = parseCmValue(cmRaw);
        const cmStr = cm > 0 ? `${cm} cM` : "";
        const rel = pickField(d, ["uppskattadRelation", "relation", "slaktskap", "relationship"]);
        const cmText = [cmStr, rel].filter(Boolean).join(" · ");
        const eventsArr = Array.isArray(d.handelser) ? (d.handelser as Array<Record<string, unknown>>) : [];
        const residencesArr = Array.isArray(d.bostader) ? (d.bostader as Array<Record<string, unknown>>) : [];
        const birthEvent = eventsArr.find((ev) => String(ev?.typ ?? "").toLowerCase().includes("föd"));
        const deathEvent = eventsArr.find((ev) => String(ev?.typ ?? "").toLowerCase().includes("död"));
        const firstResidence = residencesArr[0];

        const birth =
          pickField(d, [
            "fodd", "född", "fodelsear", "födelseår", "fodelsedatum", "födelsedatum",
            "fodelse_datum", "fodelse_ar", "birth", "birthYear", "birthDate", "foddAr", "arFodd"
          ]) ||
          String(birthEvent?.franDatum ?? birthEvent?.datum ?? birthEvent?.ar ?? "").trim() ||
          "—";
        const death =
          pickField(d, [
            "dod", "död", "dodsar", "dödsår", "dodsdatum", "dödsdatum",
            "dods_datum", "dods_ar", "death", "deathYear", "deathDate", "dodAr", "arDod"
          ]) ||
          String(deathEvent?.franDatum ?? deathEvent?.datum ?? deathEvent?.ar ?? "").trim() ||
          "—";
        const place =
          pickField(d, [
            "ort", "fodelseort", "födelseort", "fodelse_ort", "fodelseplats", "födelseplats",
            "place", "birthPlace", "hemort", "kommun", "socken", "forsamling", "församling"
          ]) ||
          String(birthEvent?.ort ?? firstResidence?.ort ?? firstResidence?.socken ?? firstResidence?.kommun ?? "").trim() ||
          "—";
        const note =
          pickField(d, [
            "anteckning", "anteckningar", "notis", "ovrigt", "övrigt", "ovrigtInfo",
            "info", "kommentar", "beskrivning", "notes", "forskningsanteckningar", "dnaAnteckning"
          ]) ||
          rel ||
          "—";

        return {
          id: Number(d.id ?? row.id),
          rowId: Number(row.id),
          label: cmStr ? `${name} (${cmStr})` : name,
          name,
          cm,
          cmText,
          birth,
          death,
          place,
          note,
        };
      });
      setPersonakterList(items);
    }
    fetchPersonakter();
    return () => {
      active = false;
    };
  }, []);

  const filteredCardPersonakter = useMemo(() => {
    const q = cardPersonaktSearch.trim().toLowerCase();
    if (!q) return personakterList;
    return personakterList.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.cmText.toLowerCase().includes(q) ||
        p.place.toLowerCase().includes(q) ||
        p.birth.toLowerCase().includes(q) ||
        p.death.toLowerCase().includes(q) ||
        p.note.toLowerCase().includes(q)
    );
  }, [personakterList, cardPersonaktSearch]);

  const filteredHypPersonakter = useMemo(() => {
    const q = hypSearch.trim().toLowerCase();
    if (!q) return personakterList;
    return personakterList.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.cmText.toLowerCase().includes(q) ||
        p.place.toLowerCase().includes(q) ||
        p.note.toLowerCase().includes(q)
    );
  }, [personakterList, hypSearch]);

  const activePersonForHyp = useMemo(() => {
    if (hypPersonaktId) {
      const found = personakterList.find((p) => String(p.id) === hypPersonaktId);
      if (found) return found;
    }
    return filteredHypPersonakter[0] ?? null;
  }, [personakterList, filteredHypPersonakter, hypPersonaktId]);

  const generatedModels = useMemo(() => {
    return buildModelsForCm(activePersonForHyp?.cm ?? 0);
  }, [activePersonForHyp]);

  const current = useMemo(
    () => scenarios.find((s) => s.id === activeId) ?? scenarios[0],
    [scenarios, activeId]
  );

  const currentNodes = (current?.nodes_json ?? []) as ExtendedNode[];
  const currentLinks = (current?.links_json ?? []) as ExtendedLink[];

  const selectedNode = useMemo(
    () => currentNodes.find((n) => n.id === selectedId) ?? null,
    [currentNodes, selectedId]
  );

  const treeBounds = useMemo(() => {
    if (currentNodes.length === 0) {
      return { minX: 0, minY: 0, maxX: 1200, maxY: 800, centerX: 400, centerY: 300 };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of currentNodes) {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + CARD_WIDTH > maxX) maxX = n.x + CARD_WIDTH;
      if (n.y + CARD_HEIGHT > maxY) maxY = n.y + CARD_HEIGHT;
    }
    return {
      minX,
      minY,
      maxX,
      maxY,
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
    };
  }, [currentNodes]);

  // Arbetsytans storlek: alltid dynamisk, även i normalt läge (fixar "osynlig vägg")
  const canvasW = Math.max(isFullscreen ? 2400 : 1400, treeBounds.maxX + (isFullscreen ? 500 : 800));
  const canvasH = Math.max(isFullscreen ? 1800 : 1200, treeBounds.maxY + (isFullscreen ? 500 : 800));

  // Centrera i stor bild – vänta tills layouten är klar
  useEffect(() => {
    if (!isFullscreen) return;
    const el = canvasWrapRef.current;
    if (!el) return;
    const timer = setTimeout(() => {
      const z = zoomRef.current;
      const targetLeft = Math.max(0, treeBounds.centerX * z - el.clientWidth / 2);
      const targetTop = Math.max(0, treeBounds.centerY * z - el.clientHeight / 2);
      el.scrollTo({ left: targetLeft, top: targetTop, behavior: "auto" });
    }, 60);
    return () => clearTimeout(timer);
    // endast på fullscreen-öppning – medvetet inte zoom/treeBounds
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFullscreen]);

  const updateCurrent = useCallback(
    (updater: (sc: Scenario) => Scenario) => {
      if (!current) return;
      setHasUnsavedChanges(true);
      setSaveStatus("idle");
      setScenarios((prev) => prev.map((sc) => (sc.id === current.id ? updater(sc) : sc)));
    },
    [current]
  );

  const persistScenario = useCallback(async (scToSave: Scenario | undefined) => {
    if (!scToSave) return;
    setErrorMsg(null);
    const sb = getSupabase();
    if (!sb) {
      setErrorMsg(supabaseConfigError());
      return;
    }
    setSaveStatus("saving");
    const { error } = await sb.from("potatiskord_scenarios").upsert({
      id: scToSave.id,
      name: scToSave.name,
      nodes_json: scToSave.nodes_json,
      links_json: scToSave.links_json,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      setErrorMsg(error.message);
      setSaveStatus("idle");
      return;
    }
    setHasUnsavedChanges(false);
    setSaveStatus("saved");
    setTimeout(() => setSaveStatus("idle"), 1400);
  }, []);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (!hasUnsavedChanges || !current) return;
    const timer = setTimeout(() => {
      persistScenario(current);
    }, 800);
    return () => clearTimeout(timer);
  }, [current, hasUnsavedChanges, persistScenario]);

  const handleSave = async () => {
    await persistScenario(current);
  };

  const handleTabSwitch = (nextId: string) => {
    if (nextId === activeId) return;
    setConfirmDeleteScenarioId(null);
    setActiveId(nextId);
    setSelectedId(null);
    setOpenPlusForId(null);
    setLinkSourceId(null);
  };

  const handleClearCanvas = () => {
    if (!current) return;
    if (current.nodes_json.length === 0 && current.links_json.length === 0) return;
    setClearConfirmText("");
    setClearModalOpen(true);
  };

  const confirmClearCanvas = () => {
    if (!current) return;
    if (clearConfirmText.trim().toUpperCase() !== "RENSA") return;
    updateCurrent((sc) => ({
      ...sc,
      nodes_json: [],
      links_json: [],
    }));
    setSelectedId(null);
    setOpenPlusForId(null);
    setLinkSourceId(null);
    setClearModalOpen(false);
    setClearConfirmText("");
  };

  const addScenario = async () => {
    const nextLetter = String.fromCharCode(97 + scenarios.length);
    const newId = `track-${Date.now()}`;
    const newSc: Scenario = {
      id: newId,
      name: `Spår ${nextLetter.toUpperCase()}`,
      nodes_json: [
        {
          id: `p-${Date.now()}`,
          type: "person",
          x: snapCoord(80),
          y: snapCoord(80),
          name: "Ny person",
          years: "",
          meta: "",
          cmValue: "—",
          birthYear: "—",
          deathYear: "—",
          birthPlace: "—",
          otherInfo: "—",
          known: false,
        } as ExtendedNode,
      ],
      links_json: [],
    };
    const sb = getSupabase();
    if (!sb) {
      setErrorMsg(supabaseConfigError());
      return;
    }
    const { error } = await sb.from("potatiskord_scenarios").insert({
      id: newSc.id,
      name: newSc.name,
      nodes_json: newSc.nodes_json,
      links_json: newSc.links_json,
    });
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setScenarios((prev) => [...prev, newSc]);
    setConfirmDeleteScenarioId(null);
    setActiveId(newId);
    setEditingScenarioId(newId);
  };

  const deleteScenario = async (targetId: string) => {
    if (scenarios.length <= 1) {
      setErrorMsg("Minst ett spår måste finnas kvar.");
      setConfirmDeleteScenarioId(null);
      return;
    }
    const target = scenarios.find((s) => s.id === targetId);
    if (!target) return;

    setErrorMsg(null);
    const sb = getSupabase();
    if (sb) {
      const { error } = await sb.from("potatiskord_scenarios").delete().eq("id", targetId);
      if (error) {
        setErrorMsg(error.message);
        return;
      }
    }

    const remaining = scenarios.filter((s) => s.id !== targetId);
    setScenarios(remaining);
    setConfirmDeleteScenarioId(null);
    if (editingScenarioId === targetId) {
      setEditingScenarioId(null);
    }
    if (activeId === targetId) {
      setActiveId(remaining[0]?.id ?? "");
      setSelectedId(null);
      setOpenPlusForId(null);
      setLinkSourceId(null);
    }
  };

  const addRelativeFromNode = (sourceNode: ExtendedNode, role: RelationRole) => {
    if (!current) return;
    const newId = `rel-${role}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    let targetX = snapCoord(sourceNode.x);
    let targetY = snapCoord(sourceNode.y);
    let defaultName = "Ny relation";
    let fromId = sourceNode.id;
    let toId = newId;

    if (role === "far") {
      targetX = snapCoord(sourceNode.x - CARD_WIDTH - GRID_SIZE);
      targetY = snapCoord(sourceNode.y - CARD_HEIGHT - GRID_SIZE);
      defaultName = "Pappa (hypotes)";
      fromId = newId;
      toId = sourceNode.id;
    } else if (role === "mor") {
      targetX = snapCoord(sourceNode.x + CARD_WIDTH + GRID_SIZE);
      targetY = snapCoord(sourceNode.y - CARD_HEIGHT - GRID_SIZE);
      defaultName = "Mamma (hypotes)";
      fromId = newId;
      toId = sourceNode.id;
    } else if (role === "syskon") {
      targetX = snapCoord(sourceNode.x + CARD_WIDTH + GRID_SIZE * 2);
      targetY = snapCoord(sourceNode.y);
      defaultName = "Syskon (hypotes)";
    }

    const newNode: ExtendedNode = {
      id: newId,
      type: "hypothesis",
      x: targetX,
      y: targetY,
      name: defaultName,
      years: "",
      meta: roleLabel(role),
      cmValue: "—",
      birthYear: "—",
      deathYear: "—",
      birthPlace: "—",
      otherInfo: roleLabel(role),
      role,
      known: false,
    };

    const newLink: ExtendedLink = {
      from: fromId,
      to: toId,
      type: "dashed",
      role,
    };

    updateCurrent((sc) => ({
      ...sc,
      nodes_json: [...sc.nodes_json, newNode],
      links_json: [...sc.links_json, newLink],
    }));
    setSelectedId(newId);
    setOpenPlusForId(null);
  };

  const handleCanvasClick = () => {
    setSelectedId(null);
    setOpenPlusForId(null);
  };

  // Hjälpare: koordinater i den o-zoomade "canvas"-rymden
  const getCanvasCoords = (e: React.MouseEvent): { x: number; y: number } | null => {
    const inner = canvasInnerRef.current;
    if (!inner) return null;
    const rect = inner.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / zoom,
      y: (e.clientY - rect.top) / zoom,
    };
  };

  const handleNodeMouseDown = (e: React.MouseEvent<HTMLDivElement>, node: ExtendedNode) => {
    e.stopPropagation();
    if (!current) return;

    if (tool === "link") {
      if (!linkSourceId) {
        setLinkSourceId(node.id);
      } else if (linkSourceId !== node.id) {
        updateCurrent((sc) => ({
          ...sc,
          links_json: [...sc.links_json, { from: linkSourceId, to: node.id, type: "dashed" }],
        }));
        setLinkSourceId(null);
      }
      return;
    }

    setSelectedId(node.id);
    const coords = getCanvasCoords(e);
    if (!coords) return;
    setDraggingId(node.id);
    setDragOffset({
      dx: coords.x - node.x,
      dy: coords.y - node.y,
    });
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!draggingId || !current) return;
    const coords = getCanvasCoords(e);
    if (!coords) return;
    const x = Math.max(0, Math.round(coords.x - dragOffset.dx));
    const y = Math.max(0, Math.round(coords.y - dragOffset.dy));
    updateCurrent((sc) => ({
      ...sc,
      nodes_json: sc.nodes_json.map((n) => (n.id === draggingId ? { ...n, x, y } : n)),
    }));
  };

  const handleCanvasMouseUp = () => {
    if (!draggingId || !current) {
      setDraggingId(null);
      return;
    }
    const releasedId = draggingId;
    setDraggingId(null);
    updateCurrent((sc) => ({
      ...sc,
      nodes_json: sc.nodes_json.map((n) =>
        n.id === releasedId ? { ...n, x: snapCoord(n.x), y: snapCoord(n.y) } : n
      ),
    }));
  };

  const deleteSelected = () => {
    if (!selectedId || !current) return;
    updateCurrent((sc) => ({
      ...sc,
      nodes_json: sc.nodes_json.filter((n) => n.id !== selectedId),
      links_json: sc.links_json.filter((l) => l.from !== selectedId && l.to !== selectedId),
    }));
    setSelectedId(null);
    setOpenPlusForId(null);
  };

  // Tar bara bort själva linjen – påverkar inte nodernas status
  const removeLink = (idx: number) => {
    if (!current) return;
    updateCurrent((sc) => ({
      ...sc,
      links_json: sc.links_json.filter((_, i) => i !== idx),
    }));
  };

  const handleFillFromPersonakt = () => {
    const found = personakterList.find((p) => String(p.id) === cardPersonaktId);
    if (!found || !selectedNode) return;
    updateCurrent((sc) => ({
      ...sc,
      nodes_json: sc.nodes_json.map((n) =>
        n.id === selectedNode.id
          ? ({
              ...n,
              name: found.name,
              personaktId: found.id,
              cmValue: found.cm > 0 ? `${found.cm} cM` : "—",
              birthYear: found.birth || "—",
              deathYear: found.death || "—",
              birthPlace: found.place || "—",
              otherInfo: found.note || "—",
              meta: found.cmText || n.meta || "",
              known: true,
            } as ExtendedNode)
          : n
      ),
    }));
  };

  const handleCreateNodeFromPersonakt = () => {
    const found = personakterList.find((p) => String(p.id) === cardPersonaktId);
    if (!found) return;
    const spot = findFreeSpot(current?.nodes_json ?? [], 200, 120);
    const newNode: ExtendedNode = {
      id: `p-act-${Date.now()}`,
      type: "person",
      x: spot.x,
      y: spot.y,
      name: found.name,
      years: found.cm > 0 ? `${found.cm} cM` : "",
      meta: found.cmText,
      personaktId: found.id,
      cmValue: found.cm > 0 ? `${found.cm} cM` : "—",
      birthYear: found.birth || "—",
      deathYear: found.death || "—",
      birthPlace: found.place || "—",
      otherInfo: found.note || "—",
      known: true,
    };
    updateCurrent((sc) => ({
      ...sc,
      nodes_json: [...sc.nodes_json, newNode],
    }));
    setSelectedId(newNode.id);
  };

  const paintHypotheticalMap = (model: HypotheticalModel) => {
    if (!current) return;
    const targetPerson = activePersonForHyp ?? {
      id: 0,
      label: "Ny hypotesperson",
      name: "Ny hypotesperson",
      cm: 0,
      cmText: "",
      birth: "—",
      death: "—",
      place: "—",
      note: "—",
    };

    const stamp = `${Date.now()}-`;
    const placed: Array<{ x: number; y: number }> = [...current.nodes_json];

    const takeSpot = (sx: number, sy: number) => {
      const s = findFreeSpot(placed, sx, sy);
      placed.push(s);
      return s;
    };

    const sAna = takeSpot(160, 40);
    const sLed = takeSpot(160, 200);
    const sMatch = takeSpot(160, 360);
    const sParent = takeSpot(440, 200);

    const anaId = `hyp-ana-${stamp}1`;
    const ledId = `hyp-led-${stamp}2`;
    const matchId = `hyp-match-${stamp}3`;
    const parentId = `hyp-parent-${stamp}4`;

    const aktFields = {
      personaktId: targetPerson.id || undefined,
      cmValue: targetPerson.cm > 0 ? `${targetPerson.cm} cM` : "—",
      birthYear: targetPerson.birth || "—",
      deathYear: targetPerson.death || "—",
      birthPlace: targetPerson.place || "—",
    };

    const anaNode: ExtendedNode = {
      id: anaId,
      type: "hypothesis",
      x: sAna.x,
      y: sAna.y,
      name: model.commonAncestorTitle || "Gemensam ana (hypotes)",
      years: `${model.prob}%`,
      meta: model.commonAncestorMeta,
      ...aktFields,
      otherInfo: [targetPerson.note !== "—" ? targetPerson.note : "", `${model.prob}% · ${model.commonAncestorMeta}`]
        .filter(Boolean)
        .join(" · "),
      role: "hypotes",
    };

    const ledNode: ExtendedNode = {
      id: ledId,
      type: "hypothesis",
      x: sLed.x,
      y: sLed.y,
      name: model.intermediateTitle || "Mellanled (hypotes)",
      years: model.title,
      meta: model.intermediateMeta,
      ...aktFields,
      otherInfo: [targetPerson.note !== "—" ? targetPerson.note : "", `${model.title} · ${model.intermediateMeta}`]
        .filter(Boolean)
        .join(" · "),
      role: "hypotes",
    };

    const matchNode: ExtendedNode = {
      id: matchId,
      type: "person",
      x: sMatch.x,
      y: sMatch.y,
      name: targetPerson.name,
      years: targetPerson.cm > 0 ? `${targetPerson.cm} cM` : "",
      meta: targetPerson.cmText || model.title,
      ...aktFields,
      otherInfo: [targetPerson.note !== "—" ? targetPerson.note : "", model.title].filter(Boolean).join(" · "),
      known: false,
    };

    const parentNode: ExtendedNode = {
      id: parentId,
      type: "hypothesis",
      x: sParent.x,
      y: sParent.y,
      name: "Förälder (hypotes)",
      years: "",
      meta: "Hypoteslinje",
      ...aktFields,
      otherInfo: [targetPerson.note !== "—" ? targetPerson.note : "", `Hypoteslinje · ${model.title}`]
        .filter(Boolean)
        .join(" · "),
      role: "hypotes",
    };

    updateCurrent((sc) => ({
      ...sc,
      nodes_json: [...sc.nodes_json, anaNode, ledNode, matchNode, parentNode],
      links_json: [
        ...sc.links_json,
        { from: anaId, to: ledId, type: "dashed" },
        { from: ledId, to: matchId, type: "dashed" },
        { from: anaId, to: parentId, type: "dashed" },
      ],
    }));
    setSelectedId(anaId);
  };

  const nodeMap = useMemo(() => {
    const map = new Map<string, ExtendedNode>();
    currentNodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [currentNodes]);

  const personaktByName = useMemo(() => {
    const map = new Map<string, PersonaktItem>();
    personakterList.forEach((p) => {
      map.set(p.name.toLowerCase(), p);
    });
    return map;
  }, [personakterList]);

  const activeDarkStyle: React.CSSProperties = {
    backgroundColor: "#111827",
    color: "#ffffff",
    borderColor: "#111827",
  };

  return (
    <div>
      {!isFullscreen && <Topbar />}

      {!isFullscreen && (
        <div className="tr-subbar">
          <div className="tr-crumb">
            Träd<span className="tr-sep">/</span><b>{projectName || "—"}</b><span className="tr-sep">/</span><b>{current?.name ?? "—"}</b>
          </div>
          <span className="tr-pill tr-pill--dna">Släktträd</span>
          <span className="tr-spacer" />
          <span style={{ fontSize: 11, color: "#4b5563", marginRight: 10 }}>
            {saveStatus === "saving"
              ? "Autosparar..."
              : saveStatus === "saved"
              ? "Autosparat ✓"
              : hasUnsavedChanges
              ? "Osparade ändringar"
              : "Synkat"}
          </span>
          <button
            className="tr-btn"
            type="button"
            style={{ marginRight: 8 }}
            onClick={() => setIsFullscreen(true)}
          >
            Stor bild
          </button>
          <button className="tr-btn" type="button" style={{ marginRight: 8 }} onClick={handleClearCanvas}>
            Rensa tavla
          </button>
          <button className="tr-btn tr-btn-primary" type="button" style={activeDarkStyle} onClick={handleSave}>
            Spara nu
          </button>
        </div>
      )}

      {!isFullscreen && errorMsg && (
        <div style={{ padding: "10px 24px", background: "#fff5f5", color: "#a4262c", borderBottom: "1px solid #e3e3e3", fontSize: "13px" }}>
          {errorMsg}
        </div>
      )}

      <div
        className="tr-layout"
        style={
          isFullscreen
            ? {
                position: "fixed",
                inset: 0,
                zIndex: 9999,
                width: "100vw",
                height: "100vh",
                overflow: "hidden",
                backgroundColor: "#ffffff",
                display: "flex",
              }
            : undefined
        }
      >
        {!isFullscreen && (
          <aside className="tr-tool-rail">
            <button
              type="button"
              className={`tr-tool ${tool === "select" ? "is-active" : ""}`}
              style={tool === "select" ? activeDarkStyle : undefined}
              onClick={() => {
                setTool("select");
                setLinkSourceId(null);
              }}
              title="Flytta kort"
            >
              <svg viewBox="0 0 16 16" fill="currentColor"><path d="M3 2l10 6-5 1-2 5z" /></svg>
              <span className="tr-tool-label">Flytta</span>
            </button>
            <button
              type="button"
              className={`tr-tool ${tool === "link" ? "is-active" : ""}`}
              style={tool === "link" ? activeDarkStyle : undefined}
              onClick={() => {
                setTool("link");
                setLinkSourceId(null);
              }}
              title="Koppla noder"
            >
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="4" cy="12" r="2" /><circle cx="12" cy="4" r="2" /><path d="M5.5 10.5l5-5" /></svg>
              <span className="tr-tool-label">Koppla</span>
            </button>
          </aside>
        )}

        <div
          className="tr-canvas-col"
          style={isFullscreen ? { flex: 1, width: "100%", height: "100%", maxWidth: "100%", display: "flex" } : undefined}
        >
          {!isFullscreen && (
            <>
              <div className="tr-scenario-bar" style={{ alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                {scenarios.map((sc) => {
                  const isActive = sc.id === current?.id;
                  const isEditing = editingScenarioId === sc.id;
                  const isConfirmingDelete = confirmDeleteScenarioId === sc.id;
                  return (
                    <div key={sc.id} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      {isEditing ? (
                        <input
                          type="text"
                          autoFocus
                          value={sc.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setHasUnsavedChanges(true);
                            setScenarios((prev) => prev.map((item) => (item.id === sc.id ? { ...item, name: val } : item)));
                          }}
                          onBlur={() => setEditingScenarioId(null)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") setEditingScenarioId(null);
                          }}
                          style={{ height: 28, fontSize: 12, padding: "0 8px", border: "1px solid #0f766e", borderRadius: 4 }}
                        />
                      ) : (
                        <>
                          <button
                            type="button"
                            className={`tr-scenario-tab ${isActive ? "is-active" : ""}`}
                            onClick={() => {
                              if (isActive) {
                                setEditingScenarioId(sc.id);
                              } else {
                                handleTabSwitch(sc.id);
                              }
                            }}
                            title="Klicka på aktivt spår för att byta namn"
                          >
                            <span className="tr-scenario-dot" />
                            {sc.name}
                            <span className="tr-scenario-count">{sc.nodes_json.length}</span>
                          </button>
                          {scenarios.length > 1 && !isConfirmingDelete && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDeleteScenarioId(sc.id);
                              }}
                              title={`Ta bort ${sc.name}`}
                              aria-label={`Ta bort ${sc.name}`}
                              style={{
                                width: 18,
                                height: 18,
                                lineHeight: "16px",
                                textAlign: "center",
                                fontSize: 12,
                                border: "1px solid transparent",
                                borderRadius: 4,
                                background: "transparent",
                                color: "#6b7280",
                                cursor: "pointer",
                                padding: 0,
                              }}
                            >
                              ×
                            </button>
                          )}
                          {isConfirmingDelete && (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteScenario(sc.id);
                                }}
                                style={{
                                  height: 22,
                                  padding: "0 7px",
                                  fontSize: 11,
                                  fontWeight: 600,
                                  borderRadius: 4,
                                  border: "1px solid #b91c1c",
                                  backgroundColor: "#b91c1c",
                                  color: "#ffffff",
                                  cursor: "pointer",
                                }}
                              >
                                Ta bort
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteScenarioId(null);
                                }}
                                style={{
                                  width: 20,
                                  height: 22,
                                  lineHeight: "20px",
                                  textAlign: "center",
                                  fontSize: 12,
                                  borderRadius: 4,
                                  border: "1px solid #d1d5db",
                                  backgroundColor: "#ffffff",
                                  color: "#4b5563",
                                  cursor: "pointer",
                                  padding: 0,
                                }}
                                title="Ångra"
                              >
                                ×
                              </button>
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
                <button type="button" className="tr-scenario-add" onClick={addScenario}>
                  + Nytt spår
                </button>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  padding: "7px 14px",
                  borderBottom: "1px solid var(--border, #e3e3e3)",
                  background: "rgba(14,116,144,0.05)",
                  fontSize: 12,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, overflowX: "auto" }}>
                  <span style={{ fontWeight: 600, whiteSpace: "nowrap" }}>Hypotes:</span>
                  <input
                    type="search"
                    value={hypSearch}
                    onChange={(e) => {
                      const val = e.target.value;
                      setHypSearch(val);
                      const q = val.trim().toLowerCase();
                      if (!q) {
                        setHypPersonaktId("");
                      } else {
                        const match = personakterList.find(
                          (p) =>
                            p.label.toLowerCase().includes(q) ||
                            p.cmText.toLowerCase().includes(q) ||
                            p.place.toLowerCase().includes(q) ||
                            p.note.toLowerCase().includes(q)
                        );
                        setHypPersonaktId(match ? String(match.id) : "");
                      }
                    }}
                    placeholder="Sök person för hypotes..."
                    style={{ height: 26, width: 165, fontSize: 11, padding: "0 6px", border: "1px solid #c8c8c8", borderRadius: 4, background: "#fff" }}
                  />
                  <select
                    value={activePersonForHyp ? String(activePersonForHyp.id) : ""}
                    onChange={(e) => setHypPersonaktId(e.target.value)}
                    style={{ height: 26, maxWidth: 230, fontSize: 11, padding: "0 6px", border: "1px solid #c8c8c8", borderRadius: 4, background: "#fff" }}
                  >
                    {filteredHypPersonakter.length === 0 ? (
                      <option value="">Ingen träff</option>
                    ) : (
                      filteredHypPersonakter.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.label}
                        </option>
                      ))
                    )}
                  </select>
                  {generatedModels.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="tr-btn"
                      style={{ height: 26, padding: "0 8px", fontSize: 11, whiteSpace: "nowrap" }}
                      onClick={() => paintHypotheticalMap(m)}
                    >
                      + {m.title} ({m.prob}%)
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div
            ref={canvasWrapRef}
            className="tr-canvas-wrap"
            style={{
              position: "relative",
              ...(isFullscreen
                ? {
                    flex: 1,
                    width: "100vw",
                    height: "100vh",
                    overflow: "auto",
                  }
                : {}),
            }}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
          >
            {isFullscreen && (
              <button
                type="button"
                className="tr-btn"
                style={{
                  position: "fixed",
                  top: 14,
                  right: 16,
                  zIndex: 10000,
                  backgroundColor: "rgba(255, 255, 255, 0.94)",
                  boxShadow: "0 2px 10px rgba(0, 0, 0, 0.14)",
                }}
                onClick={() => setIsFullscreen(false)}
              >
                Avsluta stor bild (Esc)
              </button>
            )}

            {/* Zoom-kontroller */}
            <div
              style={{
                position: "absolute",
                bottom: 16,
                right: 16,
                zIndex: 100,
                display: "flex",
                flexDirection: "column",
                gap: 4,
                backgroundColor: "rgba(255, 255, 255, 0.96)",
                border: "1px solid #cbd5e1",
                borderRadius: 8,
                padding: 4,
                boxShadow: "0 2px 8px rgba(0, 0, 0, 0.12)",
                pointerEvents: "auto",
              }}
            >
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => setZoom((z) => Math.min(MAX_ZOOM, +(z + ZOOM_STEP).toFixed(2)))}
                disabled={zoom >= MAX_ZOOM}
                title="Zooma in"
                style={{
                  width: 30,
                  height: 30,
                  fontSize: 16,
                  fontWeight: 700,
                  lineHeight: 1,
                  border: "1px solid #cbd5e1",
                  borderRadius: 4,
                  backgroundColor: "#fff",
                  color: "#111827",
                  cursor: zoom >= MAX_ZOOM ? "not-allowed" : "pointer",
                  opacity: zoom >= MAX_ZOOM ? 0.5 : 1,
                  padding: 0,
                }}
              >
                +
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => setZoom((z) => Math.max(MIN_ZOOM, +(z - ZOOM_STEP).toFixed(2)))}
                disabled={zoom <= MIN_ZOOM}
                title="Zooma ut"
                style={{
                  width: 30,
                  height: 30,
                  fontSize: 16,
                  fontWeight: 700,
                  lineHeight: 1,
                  border: "1px solid #cbd5e1",
                  borderRadius: 4,
                  backgroundColor: "#fff",
                  color: "#111827",
                  cursor: zoom <= MIN_ZOOM ? "not-allowed" : "pointer",
                  opacity: zoom <= MIN_ZOOM ? 0.5 : 1,
                  padding: 0,
                }}
              >
                −
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => setZoom(1)}
                title="Återställ zoom (1:1)"
                style={{
                  width: 30,
                  height: 22,
                  fontSize: 10,
                  fontWeight: 600,
                  lineHeight: 1,
                  border: "1px solid #cbd5e1",
                  borderRadius: 4,
                  backgroundColor: "#fff",
                  color: "#4b5563",
                  cursor: "pointer",
                  padding: 0,
                }}
              >
                {Math.round(zoom * 100)}%
              </button>
            </div>

            <div
              className="tr-canvas"
              onClick={handleCanvasClick}
              style={{
                width: canvasW * zoom,
                height: canvasH * zoom,
                position: "relative",
                transition: "width 0.15s ease-out, height 0.15s ease-out",
              }}
            >
              <div
                ref={canvasInnerRef}
                style={{
                  width: canvasW,
                  height: canvasH,
                  transform: `scale(${zoom})`,
                  transformOrigin: "0 0",
                  position: "relative",
                  transition: "transform 0.12s ease-out",
                  backgroundSize: `${GRID_SIZE}px ${GRID_SIZE}px`,
                  backgroundImage:
                    "linear-gradient(to right, rgba(0, 0, 0, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(0, 0, 0, 0.06) 1px, transparent 1px)",
                }}
              >
                <svg
  className="tr-svg"
  style={{
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
    overflow: "visible",
  }}
>
  {currentLinks.map((link, i) => {
    const a = nodeMap.get(link.from);
    const b = nodeMap.get(link.to);
    if (!a || !b) return null;
    const x1 = a.x + CARD_WIDTH / 2;
    const y1 = a.y + CARD_HEIGHT / 2;
    const x2 = b.x + CARD_WIDTH / 2;
    const y2 = b.y + CARD_HEIGHT / 2;
    const dashed = link.type === "dashed";
    const isHover = hoveredLink === i;
    const lineColor = isHover ? "#dc2626" : "#0f766e";
    const lineWidth = isHover ? 3.5 : 2.5;

    return (
      <g
        key={i}
        style={{ cursor: "pointer" }}
        onMouseEnter={() => setHoveredLink(i)}
        onMouseLeave={() => setHoveredLink((h) => (h === i ? null : h))}
        onClick={(e) => {
          e.stopPropagation();
          removeLink(i);
        }}
      >
        <title>Klicka för att ta bort linjen</title>
        {/* Osynlig men klickbar träffyta – 22 px bred */}
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          style={{
            stroke: "rgba(0,0,0,0.001)",
            strokeWidth: 22,
            pointerEvents: "stroke",
          }}
        />
        {/* Synlig grön linje */}
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          strokeDasharray={dashed ? "7 5" : undefined}
          style={{
            stroke: lineColor,
            strokeWidth: lineWidth,
            strokeLinecap: "round",
            pointerEvents: "none",
            transition: "stroke 0.12s, stroke-width 0.12s",
          }}
        />
        <circle
          cx={x1}
          cy={y1}
          r={4}
          style={{ fill: lineColor, pointerEvents: "none", transition: "fill 0.12s" }}
        />
        <circle
          cx={x2}
          cy={y2}
          r={4}
          style={{ fill: lineColor, pointerEvents: "none", transition: "fill 0.12s" }}
        />
      </g>
    );
  })}
</svg>

                <div className="tr-nodes">
                  {currentNodes.map((n) => {
                    const isVerified = Boolean(n.known);
                    const isSelected = selectedId === n.id;
const isHighlighted =
                   n.personaktId !== undefined &&
                   HIGHLIGHTED_PERSONAKT_IDS.includes(Number(n.personaktId));
                    const isPlusOpen = openPlusForId === n.id;
                    const matchedAct =
                      (n.personaktId
                        ? personakterList.find(
                            (p) =>
                              String(p.id) === String(n.personaktId) ||
                              String(p.rowId ?? "") === String(n.personaktId) ||
                              String((p as unknown as { snId?: string }).snId ?? "").toLowerCase() ===
                                String(n.personaktId).toLowerCase()
                          )
                        : undefined) ??
                      personaktByName.get((n.name ?? "").trim().toLowerCase());

                    const cleanVal = (v?: unknown) => {
                      const s = String(v ?? "").trim();
                      return s && s !== "—" ? s : "";
                    };
                    const birthDisplay = cleanVal(matchedAct?.birth) || cleanVal(n.birthYear) || "—";

                    return (
                      <div
                        key={n.id}
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => handleNodeMouseDown(e, n)}
                        className={`tr-node tr-node--${n.type} ${isVerified ? "is-known" : ""} ${
                          isSelected ? "is-selected" : ""
                        } ${linkSourceId === n.id ? "is-link-source" : ""}`}
                        style={{
                          left: `${n.x}px`,
                          top: `${n.y}px`,
                          width: `${CARD_WIDTH}px`,
                          minWidth: `${CARD_WIDTH}px`,
                          maxWidth: `${CARD_WIDTH}px`,
                          height: `${CARD_HEIGHT}px`,
                          minHeight: `${CARD_HEIGHT}px`,
                          maxHeight: `${CARD_HEIGHT}px`,
                          boxSizing: "border-box",
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          overflow: "visible",
                          padding: "0 7px",
                          backgroundColor: isHighlighted
  			  ? "#fef9c3"
                          : isVerified
                          ? "#ecfdf5"
                          : isSelected
                          ? "#f8fafc"
                          : "#ffffff",
                          border: isHighlighted
                          ? "2px solid #ca8a04"
                          : isVerified 
                          ? "2px solid #0f766e"
                          : isSelected
                          ? "2px solid #111827"
                          : undefined,
                          boxShadow: isHighlighted
                          ? "0 0 0 2px rgba(202, 138, 4, 0.28)"
                          : isVerified
                          ? "0 0 0 2px rgba(15, 118, 110, 0.22)"
                          : undefined,                        }}
                      >
                        <div
                          className="tr-node-name"
                          style={{
                            flex: "1 1 auto",
                            minWidth: 0,
                            fontSize: "11px",
                            lineHeight: 1,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            color: isVerified ? "#064e3b" : undefined,
                          }}
                          title={n.name}
                        >
                          {isVerified && matchedAct ? (
                            <Link
                              href={`/persons?id=${matchedAct?.id ?? (matchedAct as unknown as { rowId?: number })?.rowId ?? ""}`}
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              style={{ color: "inherit", textDecoration: "underline" }}
                            >
                              {n.name}
                            </Link>
                          ) : (
                            n.name
                          )}
                        </div>

                        <span
                          style={{
                            flex: "0 0 auto",
                            fontSize: "10px",
                            lineHeight: 1,
                            whiteSpace: "nowrap",
                            color: isVerified ? "#065f46" : "#4b5563",
                          }}
                        >
                          Född: {birthDisplay}
                        </span>

                        <button
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedId(n.id);
                            setOpenPlusForId(isPlusOpen ? null : n.id);
                          }}
                          title="Lägg till syskon, mamma eller pappa"
                          aria-label="Lägg till relation"
                          style={{
                            flex: "0 0 17px",
                            width: 17,
                            height: 17,
                            lineHeight: "15px",
                            textAlign: "center",
                            fontSize: 12,
                            fontWeight: 700,
                            border: "1px solid #0f766e",
                            borderRadius: 4,
                            backgroundColor: isPlusOpen ? "#0f766e" : "#ffffff",
                            color: isPlusOpen ? "#ffffff" : "#0f766e",
                            cursor: "pointer",
                            padding: 0,
                          }}
                        >
                          +
                        </button>

                        {isPlusOpen && (
                          <div
                            onMouseDown={(e) => e.stopPropagation()}
                            style={{
                              position: "absolute",
                              top: `${CARD_HEIGHT + 4}px`,
                              left: 0,
                              zIndex: 30,
                              display: "flex",
                              gap: 4,
                              padding: 4,
                              backgroundColor: "#ffffff",
                              border: "1px solid #cbd5e1",
                              borderRadius: 6,
                              boxShadow: "0 4px 12px rgba(0,0,0,0.12)",
                            }}
                          >
                            <button
                              type="button"
                              className="tr-btn"
                              style={{ height: 22, padding: "0 6px", fontSize: 10 }}
                              onClick={() => addRelativeFromNode(n, "syskon")}
                            >
                              + Syskon
                            </button>
                            <button
                              type="button"
                              className="tr-btn"
                              style={{ height: 22, padding: "0 6px", fontSize: 10 }}
                              onClick={() => addRelativeFromNode(n, "mor")}
                            >
                              + Mamma
                            </button>
                            <button
                              type="button"
                              className="tr-btn"
                              style={{ height: 22, padding: "0 6px", fontSize: 10 }}
                              onClick={() => addRelativeFromNode(n, "far")}
                            >
                              + Pappa
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {!isFullscreen && (
          <aside className="tr-info-panel">
            <div className="tr-panel" style={{ minWidth: 0, maxWidth: "100%", boxSizing: "border-box" }}>
              <h3 className="tr-panel-title">Personakt &amp; nod</h3>

              <div style={{ marginBottom: "10px", padding: "8px", background: "rgba(14,116,144,0.06)", borderRadius: "6px", border: "1px solid rgba(14,116,144,0.22)", minWidth: 0, maxWidth: "100%", boxSizing: "border-box" }}>
                <input
                  type="search"
                  value={cardPersonaktSearch}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCardPersonaktSearch(val);
                    const q = val.trim().toLowerCase();
                    if (!q) {
                      setCardPersonaktId("");
                    } else {
                      const match = personakterList.find(
                        (p) =>
                          p.label.toLowerCase().includes(q) ||
                          p.cmText.toLowerCase().includes(q) ||
                          p.place.toLowerCase().includes(q) ||
                          p.birth.toLowerCase().includes(q) ||
                          p.death.toLowerCase().includes(q) ||
                          p.note.toLowerCase().includes(q)
                      );
                      setCardPersonaktId(match ? String(match.id) : "");
                    }
                  }}
                  placeholder="Sök personakt till kort..."
                  style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", height: "28px", fontSize: "12px", marginBottom: "6px", padding: "0 6px", border: "1px solid #c8c8c8", borderRadius: "4px" }}
                />
                <select
                  value={cardPersonaktId}
                  onChange={(e) => setCardPersonaktId(e.target.value)}
                  style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", height: "30px", fontSize: "12px", marginBottom: "6px", border: "1px solid #c8c8c8", borderRadius: "4px", padding: "0 6px" }}
                >
                  <option value="">-- Välj personakt ({filteredCardPersonakter.length}) --</option>
                  {filteredCardPersonakter.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <div style={{ display: "flex", gap: "6px" }}>
                  <button
                    type="button"
                    className="tr-btn"
                    disabled={!cardPersonaktId || !selectedNode}
                    style={{ flex: 1, minWidth: 0, height: "28px", fontSize: "11px", padding: "0 6px" }}
                    onClick={handleFillFromPersonakt}
                  >
                    Fyll i nod
                  </button>
                  <button
                    type="button"
                    className="tr-btn"
                    disabled={!cardPersonaktId}
                    style={{ flex: 1, minWidth: 0, height: "28px", fontSize: "11px", padding: "0 6px" }}
                    onClick={handleCreateNodeFromPersonakt}
                  >
                    + Ny nod
                  </button>
                </div>
              </div>

              {selectedNode && (
                <>
                  <label style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>
                    Namn / Hypotesnamn
                    <input
                      type="text"
                      value={selectedNode.name ?? selectedNode.text ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateCurrent((sc) => ({
                          ...sc,
                          nodes_json: sc.nodes_json.map((n) =>
                            n.id === selectedNode.id
                              ? n.type === "label" || n.type === "note"
                                ? { ...n, text: val }
                                : { ...n, name: val }
                              : n
                          ),
                        }));
                      }}
                      style={{ width: "100%", minWidth: 0, boxSizing: "border-box", height: "28px", marginTop: "2px", padding: "0 8px", border: "1px solid #c8c8c8" }}
                    />
                  </label>

                  <label style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>
                    cM
                    <input
                      type="text"
                      value={selectedNode.cmValue ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateCurrent((sc) => ({
                          ...sc,
                          nodes_json: sc.nodes_json.map((n) =>
                            n.id === selectedNode.id ? ({ ...n, cmValue: val } as ExtendedNode) : n
                          ),
                        }));
                      }}
                      style={{ width: "100%", minWidth: 0, boxSizing: "border-box", height: "28px", marginTop: "2px", padding: "0 8px", border: "1px solid #c8c8c8" }}
                    />
                  </label>

                  <label style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>
                    Född
                    <input
                      type="text"
                      value={selectedNode.birthYear ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateCurrent((sc) => ({
                          ...sc,
                          nodes_json: sc.nodes_json.map((n) =>
                            n.id === selectedNode.id ? ({ ...n, birthYear: val } as ExtendedNode) : n
                          ),
                        }));
                      }}
                      style={{ width: "100%", minWidth: 0, boxSizing: "border-box", height: "28px", marginTop: "2px", padding: "0 8px", border: "1px solid #c8c8c8" }}
                    />
                  </label>

                  <label style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>
                    Död
                    <input
                      type="text"
                      value={selectedNode.deathYear ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateCurrent((sc) => ({
                          ...sc,
                          nodes_json: sc.nodes_json.map((n) =>
                            n.id === selectedNode.id ? ({ ...n, deathYear: val } as ExtendedNode) : n
                          ),
                        }));
                      }}
                      style={{ width: "100%", minWidth: 0, boxSizing: "border-box", height: "28px", marginTop: "2px", padding: "0 8px", border: "1px solid #c8c8c8" }}
                    />
                  </label>

                  <label style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>
                    Ort
                    <input
                      type="text"
                      value={selectedNode.birthPlace ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateCurrent((sc) => ({
                          ...sc,
                          nodes_json: sc.nodes_json.map((n) =>
                            n.id === selectedNode.id ? ({ ...n, birthPlace: val } as ExtendedNode) : n
                          ),
                        }));
                      }}
                      style={{ width: "100%", minWidth: 0, boxSizing: "border-box", height: "28px", marginTop: "2px", padding: "0 8px", border: "1px solid #c8c8c8" }}
                    />
                  </label>

                  <label style={{ display: "block", fontSize: "12px", marginBottom: "8px" }}>
                    Övrigt
                    <input
                      type="text"
                      value={selectedNode.otherInfo ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateCurrent((sc) => ({
                          ...sc,
                          nodes_json: sc.nodes_json.map((n) =>
                            n.id === selectedNode.id ? ({ ...n, otherInfo: val } as ExtendedNode) : n
                          ),
                        }));
                      }}
                      style={{ width: "100%", minWidth: 0, boxSizing: "border-box", height: "28px", marginTop: "2px", padding: "0 8px", border: "1px solid #c8c8c8" }}
                    />
                  </label>

                  <button
                    type="button"
                    className="tr-btn"
                    style={{ width: "100%", color: "#b91c1c", borderColor: "#fca5a5" }}
                    onClick={deleteSelected}
                  >
                    Ta bort markerad nod
                  </button>
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {clearModalOpen && (
        <div
          onClick={() => {
            setClearModalOpen(false);
            setClearConfirmText("");
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 10010,
            backgroundColor: "rgba(0,0,0,0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: "#ffffff",
              borderRadius: 8,
              padding: 20,
              maxWidth: 380,
              width: "100%",
              boxShadow: "0 12px 32px rgba(0,0,0,0.2)",
            }}
          >
            <h3 style={{ margin: "0 0 8px", fontSize: 16 }}>Rensa tavlan?</h3>
            <p style={{ margin: "0 0 12px", fontSize: 13, color: "#4b5563" }}>
              Skriv <b>RENSA</b> för att ta bort alla noder och kopplingar i det aktiva spåret.
            </p>
            <input
              type="text"
              value={clearConfirmText}
              onChange={(e) => setClearConfirmText(e.target.value)}
              placeholder="Skriv RENSA"
              style={{ width: "100%", boxSizing: "border-box", height: 32, padding: "0 8px", marginBottom: 12, border: "1px solid #c8c8c8", borderRadius: 4 }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                className="tr-btn"
                onClick={() => {
                  setClearModalOpen(false);
                  setClearConfirmText("");
                }}
              >
                Avbryt
              </button>
              <button
                type="button"
                className="tr-btn tr-btn-primary"
                style={activeDarkStyle}
                disabled={clearConfirmText.trim().toUpperCase() !== "RENSA"}
                onClick={confirmClearCanvas}
              >
                Rensa
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
