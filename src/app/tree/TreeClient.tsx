"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Topbar } from "@/components/Topbar";
import { getSupabase, supabaseConfigError } from "@/lib/supabaseClient";
import type { Scenario, TreeLink, TreeNode } from "@/lib/types";

interface PersonaktItem {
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
const CARD_WIDTH = GRID_SIZE * 5;
const CARD_HEIGHT = GRID_SIZE * 3;

function parseCmValue(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(",", ".").replace(/[^0-9.]/g, "");
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function snapCoord(val: number): number {
  return Math.max(0, Math.round(val / GRID_SIZE) * GRID_SIZE);
}

function roleLabel(role?: RelationRole): string {
  if (role === "far") return "Pappa";
  if (role === "mor") return "Mamma";
  if (role === "syskon") return "Syskon";
  if (role === "barn") return "Barn";
  return "Hypotes";
}

function buildModelsForCm(cm: number): HypotheticalModel[] {
  const effectiveCm = cm > 0 ? cm : 200;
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
      commonAncestorMeta: "Yvonnes fars föräldrar",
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openPlusForId, setOpenPlusForId] = useState<string | null>(null);
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [tool, setTool] = useState<"select" | "link">("select");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError);

  const [personakterList, setPersonakterList] = useState<PersonaktItem[]>([]);
  const [personaktSearch, setPersonaktSearch] = useState<string>("");
  const [selectedPersonaktId, setSelectedPersonaktId] = useState<string>("");

  const isFirstRender = useRef(true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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
          (typeof d.visningsnamn === "string" && d.visningsnamn.trim()) ||
          [d.fnamn, d.enamn]
            .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
            .join(" ")
            .trim() ||
          `Person #${row.id}`;
        const cm = parseCmValue(d.totalCm ?? d.delatCm);
        const cmStr = cm > 0 ? `${cm} cM` : "";
        const rel = typeof d.uppskattadRelation === "string" ? d.uppskattadRelation.trim() : "";
        const cmText = [cmStr, rel].filter(Boolean).join(" · ");
        const birth =
          (typeof d.fodd === "string" && d.fodd.trim()) ||
          (typeof d.fodelsear === "string" && d.fodelsear.trim()) ||
          (typeof d.birth === "string" && d.birth.trim()) ||
          "—";
        const death =
          (typeof d.dod === "string" && d.dod.trim()) ||
          (typeof d.dodsar === "string" && d.dodsar.trim()) ||
          (typeof d.death === "string" && d.death.trim()) ||
          "—";
        const place =
          (typeof d.ort === "string" && d.ort.trim()) ||
          (typeof d.fodelseort === "string" && d.fodelseort.trim()) ||
          (typeof d.place === "string" && d.place.trim()) ||
          "—";
        const note =
          rel ||
          (typeof d.anteckning === "string" && d.anteckning.trim()) ||
          (typeof d.notis === "string" && d.notis.trim()) ||
          "—";

        return {
          id: Number(d.id ?? row.id),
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

  const filteredPersonakter = useMemo(() => {
    const q = personaktSearch.trim().toLowerCase();
    if (!q) return personakterList;
    return personakterList.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.cmText.toLowerCase().includes(q) ||
        p.place.toLowerCase().includes(q)
    );
  }, [personakterList, personaktSearch]);

  const activePersonForHyp = useMemo(() => {
    if (selectedPersonaktId) {
      const found = personakterList.find((p) => String(p.id) === selectedPersonaktId);
      if (found) return found;
    }
    return filteredPersonakter.find((p) => p.cm > 0) ?? filteredPersonakter[0] ?? null;
  }, [personakterList, filteredPersonakter, selectedPersonaktId]);

  const generatedModels = useMemo(() => {
    return buildModelsForCm(activePersonForHyp?.cm ?? 0);
  }, [activePersonForHyp]);

  const current = useMemo(
    () => scenarios.find((s) => s.id === activeId) ?? scenarios[0],
    [scenarios, activeId]
  );

  const currentNodes = (current?.nodes_json ?? []) as ExtendedNode[];
  const currentLinks = (current?.links_json ?? []) as ExtendedLink[];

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
    if (hasUnsavedChanges || saveStatus === "saving") {
      const ok = window.confirm(
        "Det finns osparade ändringar som håller på att sparas. Vill du byta spårflik ändå?"
      );
      if (!ok) return;
    }
    setActiveId(nextId);
    setSelectedId(null);
    setOpenPlusForId(null);
    setLinkSourceId(null);
  };

  const handleClearCanvas = () => {
    if (!current) return;
    updateCurrent((sc) => ({
      ...sc,
      nodes_json: [],
      links_json: [],
    }));
    setSelectedId(null);
    setOpenPlusForId(null);
    setLinkSourceId(null);
  };

  const addScenario = async () => {
    if (hasUnsavedChanges || saveStatus === "saving") {
      const ok = window.confirm(
        "Det finns osparade ändringar. Vill du skapa ett nytt spår ändå?"
      );
      if (!ok) return;
    }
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
    setActiveId(newId);
    setEditingScenarioId(newId);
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
    const parent = e.currentTarget.parentElement;
    if (!parent) return;
    const parentRect = parent.getBoundingClientRect();
    setDraggingId(node.id);
    setDragOffset({
      dx: e.clientX - parentRect.left - node.x,
      dy: e.clientY - parentRect.top - node.y,
    });
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!draggingId || !current) return;
    const parentRect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.round(e.clientX - parentRect.left - dragOffset.dx));
    const y = Math.max(0, Math.round(e.clientY - parentRect.top - dragOffset.dy));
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

  const clearLinkAndVerifyNodes = (idx: number) => {
    if (!current) return;
    const targetLink = currentLinks[idx];
    if (!targetLink) return;
    updateCurrent((sc) => ({
      ...sc,
      nodes_json: sc.nodes_json.map((n) =>
        n.id === targetLink.from || n.id === targetLink.to
          ? { ...n, known: true }
          : n
      ),
      links_json: sc.links_json.filter((_, i) => i !== idx),
    }));
  };

  const handleFillFromPersonakt = () => {
    const found = personakterList.find((p) => String(p.id) === selectedPersonaktId);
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
              otherInfo: found.note || (n as ExtendedNode).otherInfo || "—",
              meta: found.cmText || n.meta || "",
            } as ExtendedNode)
          : n
      ),
    }));
  };

  const handleCreateNodeFromPersonakt = () => {
    const found = personakterList.find((p) => String(p.id) === selectedPersonaktId);
    if (!found) return;
    const newNode: ExtendedNode = {
      id: `p-act-${Date.now()}`,
      type: "person",
      x: snapCoord(240),
      y: snapCoord(160),
      name: found.name,
      years: "",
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
      label: "Hypotetisk matchning",
      name: "Hypotetisk matchning",
      cm: 122.2,
      cmText: "122.2 cM",
      birth: "—",
      death: "—",
      place: "—",
      note: "—",
    };

    const stamp = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const shiftX = snapCoord((current.nodes_json.length % 3) * 80);

    const anaId = `hyp-ana-${stamp}`;
    const ledId = `hyp-led-${stamp}`;
    const matchId = `hyp-match-${stamp}`;
    const farId = `hyp-far-${stamp}`;
    const yvonneId = `hyp-yvonne-${stamp}`;

    const anaNode: ExtendedNode = {
      id: anaId,
      type: "hypothesis",
      x: snapCoord(160 + shiftX),
      y: snapCoord(40),
      name: model.commonAncestorTitle,
      years: `${model.prob}%`,
      meta: model.commonAncestorMeta,
      cmValue: "—",
      birthYear: "—",
      deathYear: "—",
      birthPlace: "—",
      otherInfo: `${model.prob}% · ${model.commonAncestorMeta}`,
      role: "hypotes",
    };

    const ledNode: ExtendedNode = {
      id: ledId,
      type: "hypothesis",
      x: snapCoord(160 + shiftX),
      y: snapCoord(200),
      name: model.intermediateTitle,
      years: model.title,
      meta: model.intermediateMeta,
      cmValue: "—",
      birthYear: "—",
      deathYear: "—",
      birthPlace: "—",
      otherInfo: model.title,
      role: "hypotes",
    };

    const matchNode: ExtendedNode = {
      id: matchId,
      type: "person",
      x: snapCoord(160 + shiftX),
      y: snapCoord(360),
      name: targetPerson.name,
      years: targetPerson.cm > 0 ? `${targetPerson.cm} cM` : "",
      meta: model.title,
      personaktId: targetPerson.id || undefined,
      cmValue: targetPerson.cm > 0 ? `${targetPerson.cm} cM` : "—",
      birthYear: targetPerson.birth || "—",
      deathYear: targetPerson.death || "—",
      birthPlace: targetPerson.place || "—",
      otherInfo: model.title,
      known: false,
    };

    const farNode: ExtendedNode = {
      id: farId,
      type: "hypothesis",
      x: snapCoord(440 + shiftX),
      y: snapCoord(200),
      name: "Pappa (hypotes)",
      years: "f. ~1910?",
      meta: "Faderslinje",
      cmValue: "—",
      birthYear: "~1910?",
      deathYear: "—",
      birthPlace: "—",
      otherInfo: "Faderslinje",
      role: "far",
    };

    const yvonneNode: ExtendedNode = {
      id: yvonneId,
      type: "person",
      x: snapCoord(440 + shiftX),
      y: snapCoord(360),
      years: "f. 1942",
      meta: "Hypotetisk koppling",
      cmValue: "—",
      birthYear: "1942",
      deathYear: "—",
      birthPlace: "—",
      otherInfo: "Testperson",
      known: false,
    };

    const newLinks: ExtendedLink[] = [
      { from: anaId, to: ledId, type: "dashed", role: "hypotes" },
      { from: ledId, to: matchId, type: "dashed", role: "hypotes" },
      { from: anaId, to: farId, type: "dashed", role: "far" },
      { from: farId, to: yvonneId, type: "dashed", role: "barn" },
    ];

    updateCurrent((sc) => ({
      ...sc,
      nodes_json: [...sc.nodes_json, anaNode, ledNode, matchNode, farNode, yvonneNode],
      links_json: [...sc.links_json, ...newLinks],
    }));
    setSelectedId(anaId);
  };

  const selectedNode = useMemo(
    () => currentNodes.find((n) => n.id === selectedId) ?? null,
    [currentNodes, selectedId]
  );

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

  const fullscreenWrapperStyle: React.CSSProperties = isFullscreen
    ? {
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        backgroundColor: "#ffffff",
        display: "flex",
        flexDirection: "column",
      }
    : {};

  return (
    <div style={fullscreenWrapperStyle}>
      {!isFullscreen && <Topbar />}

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
          onClick={() => setIsFullscreen((v) => !v)}
        >
          {isFullscreen ? "Avsluta stor bild (Esc)" : "Stor bild"}
        </button>
        <button className="tr-btn" type="button" style={{ marginRight: 8 }} onClick={handleClearCanvas}>
          Rensa tavla
        </button>
        <button className="tr-btn tr-btn-primary" type="button" style={activeDarkStyle} onClick={handleSave}>
          Spara nu
        </button>
      </div>

      {errorMsg && (
        <div style={{ padding: "10px 24px", background: "#fff5f5", color: "#a4262c", borderBottom: "1px solid #e3e3e3", fontSize: "13px" }}>
          {errorMsg}
        </div>
      )}

      <div className="tr-layout" style={isFullscreen ? { flex: 1, height: "100%", overflow: "hidden" } : undefined}>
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

        <div className="tr-canvas-col" style={isFullscreen ? { flex: 1, maxWidth: "100%" } : undefined}>
          <div className="tr-scenario-bar" style={{ alignItems: "center", flexWrap: "wrap", gap: 6 }}>
            {scenarios.map((sc) => {
              const isActive = sc.id === current?.id;
              const isEditing = editingScenarioId === sc.id;
              return (
                <div key={sc.id} style={{ display: "inline-flex", alignItems: "center" }}>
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
              alignItems: "center",
              gap: 8,
              padding: "7px 14px",
              borderBottom: "1px solid var(--border, #e3e3e3)",
              background: "rgba(14,116,144,0.05)",
              overflowX: "auto",
              fontSize: 12,
            }}
          >
            <span style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
              {activePersonForHyp
                ? `Måla hypoteskarta för ${activePersonForHyp.name}${activePersonForHyp.cm > 0 ? ` (${activePersonForHyp.cm} cM)` : ""}:`
                : "Måla hypoteskarta:"}
            </span>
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

          <div
            className="tr-canvas-wrap"
            style={isFullscreen ? { flex: 1, height: "calc(100vh - 125px)" } : undefined}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
          >
            <div
              className="tr-canvas"
              onClick={handleCanvasClick}
              style={{
                backgroundSize: `${GRID_SIZE}px ${GRID_SIZE}px`,
                backgroundImage:
                  "linear-gradient(to right, rgba(0, 0, 0, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(0, 0, 0, 0.06) 1px, transparent 1px)",
              }}
            >
              <svg className="tr-svg">
                {currentLinks.map((link, i) => {
                  const a = nodeMap.get(link.from);
                  const b = nodeMap.get(link.to);
                  if (!a || !b) return null;
                  const x1 = a.x + CARD_WIDTH / 2;
                  const y1 = a.y + CARD_HEIGHT / 2;
                  const x2 = b.x + CARD_WIDTH / 2;
                  const y2 = b.y + CARD_HEIGHT / 2;
                  const dashed = link.type === "dashed";

                  return (
                    <g
                      key={i}
                      style={{ cursor: "pointer" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        clearLinkAndVerifyNodes(i);
                      }}
                    >
                      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} />
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        className={`tr-link ${dashed ? "tr-link--dashed" : ""}`}
                      />
                      <circle cx={x1} cy={y1} r={3} className={`tr-link-dot ${dashed ? "tr-link-dot--dashed" : ""}`} />
                      <circle cx={x2} cy={y2} r={3} className={`tr-link-dot ${dashed ? "tr-link-dot--dashed" : ""}`} />
                    </g>
                  );
                })}
              </svg>

              <div className="tr-nodes">
                {currentNodes.map((n) => {
                  const isVerified = Boolean(n.known);
                  const isSelected = selectedId === n.id;
                  const isPlusOpen = openPlusForId === n.id;
                  const matchedAct =
                    (n.personaktId
                      ? personakterList.find((p) => p.id === n.personaktId)
                      : undefined) ??
                    personaktByName.get((n.name ?? "").trim().toLowerCase());

                  const cmDisplay =
                    n.cmValue ||
                    (matchedAct && matchedAct.cm > 0 ? `${matchedAct.cm} cM` : "—");
                  const birthDisplay = n.birthYear || matchedAct?.birth || "—";
                  const deathDisplay = n.deathYear || matchedAct?.death || "—";
                  const placeDisplay = n.birthPlace || matchedAct?.place || "—";
                  const otherDisplay = (n as ExtendedNode).otherInfo || n.meta || matchedAct?.note || "—";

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
                        overflow: "visible",
                        padding: "5px 8px",
                        backgroundColor: isVerified ? "#ecfdf5" : isSelected ? "#f8fafc" : "#ffffff",
                        border: isVerified
                          ? "2px solid #0f766e"
                          : isSelected
                          ? "2px solid #111827"
                          : undefined,
                        boxShadow: isVerified
                          ? "0 0 0 2px rgba(15, 118, 110, 0.22)"
                          : undefined,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                        <span
                          className="tr-node-tag"
                          style={{
                            color: isVerified ? "#0f766e" : undefined,
                            fontWeight: isVerified ? 700 : undefined,
                            fontSize: "9px",
                          }}
                        >
                          {isVerified ? "Verifierad" : n.type === "person" ? "Person" : "Hypotes"}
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
                          style={{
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
                      </div>

                      <div
                        className="tr-node-name"
                        style={{
                          fontSize: "12px",
                          lineHeight: 1.2,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          color: isVerified ? "#064e3b" : undefined,
                        }}
                        title={n.name}
                      >
                        {matchedAct ? (
                          <Link
                            href={`/personakter?id=${matchedAct.id}`}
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

                      <div
                        style={{
                          fontSize: "10px",
                          lineHeight: 1.22,
                          color: isVerified ? "#065f46" : "#4b5563",
                          marginTop: 2,
                        }}
                      >
                        <div>cM: {cmDisplay} · Född: {birthDisplay}</div>
                        <div>Död: {deathDisplay} · Ort: {placeDisplay}</div>
                        <div
                          style={{
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            marginTop: 1,
                          }}
                          title={otherDisplay}
                        >
                          Övrigt: {otherDisplay}
                        </div>
                      </div>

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

        {!isFullscreen && (
          <aside className="tr-info-panel">
            <div className="tr-panel" style={{ minWidth: 0, maxWidth: "100%", boxSizing: "border-box" }}>
              <h3 className="tr-panel-title">Personakt &amp; nod</h3>

              <div style={{ marginBottom: "10px", padding: "8px", background: "rgba(14,116,144,0.06)", borderRadius: "6px", border: "1px solid rgba(14,116,144,0.22)", minWidth: 0, maxWidth: "100%", boxSizing: "border-box" }}>
                <input
                  type="search"
                  value={personaktSearch}
                  onChange={(e) => setPersonaktSearch(e.target.value)}
                  placeholder="Sök personakt..."
                  style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", height: "28px", fontSize: "12px", marginBottom: "6px", padding: "0 6px", border: "1px solid #c8c8c8", borderRadius: "4px" }}
                />
                <select
                  value={selectedPersonaktId}
                  onChange={(e) => setSelectedPersonaktId(e.target.value)}
                  style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", height: "30px", fontSize: "12px", marginBottom: "6px", border: "1px solid #c8c8c8", borderRadius: "4px", padding: "0 6px" }}
                >
                  <option value="">-- Välj personakt ({filteredPersonakter.length}) --</option>
                  {filteredPersonakter.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <div style={{ display: "flex", gap: "6px" }}>
                  <button
                    type="button"
                    className="tr-btn"
                    disabled={!selectedPersonaktId || !selectedNode}
                    style={{ flex: 1, minWidth: 0, height: "28px", fontSize: "11px", padding: "0 6px" }}
                    onClick={handleFillFromPersonakt}
                  >
                    Fyll i nod
                  </button>
                  <button
                    type="button"
                    className="tr-btn"
                    disabled={!selectedPersonaktId}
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

                  <label style={{ display: "block", fontSize: "12px", marginBottom: "10px" }}>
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

                  <button type="button" className="tr-btn" onClick={deleteSelected}>
                    Ta bort nod
                  </button>
                </>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
