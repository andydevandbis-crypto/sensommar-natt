"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Topbar } from "@/components/Topbar";
import { getSupabase, supabaseConfigError } from "@/lib/supabaseClient";

interface PersonaktData {
  id: number;
  personId?: string;
  visningsnamn?: string;
  fnamn?: string;
  enamn?: string;
  kitId?: string;
  testTyp?: string;
  totalCm?: string | number;
  delatCm?: number;
  segment?: number;
  langstaSegmentCm?: number;
  icw?: number;
  uppskattadRelation?: string;
  tradNamn?: string;
}

interface DnaMatchRow {
  id: number;
  personId: string;
  name: string;
  kitId: string;
  testTyp: string;
  cm: number;
  segment: number | null;
  longestCm: number | null;
  icw: number | null;
  estimatedRelation: string;
  tradNamn: string;
}

interface RelationModel {
  id: string;
  label: string;
  shortLabel: string;
  mean: number;
  sd: number;
  minCm: number;
  maxCm: number;
  generationStep: number; // 0 = samma gen, 1 = 1 gen upp/ned, 2 = 2 gen, 3 = 3 gen, 4 = 4+ gen
  branchHint: string;
}

const RELATION_MODELS: RelationModel[] = [
  {
    id: "parent_child",
    label: "Förälder / Barn",
    shortLabel: "Förälder/Barn",
    mean: 3485,
    sd: 140,
    minCm: 2376,
    maxCm: 3720,
    generationStep: 1,
    branchHint: "Direkt linje (1 generation)",
  },
  {
    id: "full_sibling",
    label: "Helsyskon",
    shortLabel: "Helsyskon",
    mean: 2612,
    sd: 260,
    minCm: 1613,
    maxCm: 3488,
    generationStep: 0,
    branchHint: "Samma föräldrapar",
  },
  {
    id: "grand_aunt_uncle_half_sib",
    label: "Far-/Morförälder · Barnbarn · Halvsyskon · Faster/Farbror/Moster/Morbror",
    shortLabel: "2:a grad (Mor-/Farförälder / Halvsyskon)",
    mean: 1750,
    sd: 340,
    minCm: 900,
    maxCm: 2450,
    generationStep: 2,
    branchHint: "2 generationer / en förälder gemensam",
  },
  {
    id: "first_cousin",
    label: "Kusin (1st cousin)",
    shortLabel: "Kusin",
    mean: 866,
    sd: 190,
    minCm: 396,
    maxCm: 1397,
    generationStep: 2,
    branchHint: "Gemensamma far-/morföräldrar",
  },
  {
    id: "half_cousin_1c1r",
    label: "Halvkusin · Kusinbarn (1C1R)",
    shortLabel: "Halvkusin / Kusinbarn",
    mean: 433,
    sd: 135,
    minCm: 137,
    maxCm: 880,
    generationStep: 3,
    branchHint: "Gammelfar-/morföräldragren",
  },
  {
    id: "second_cousin",
    label: "Syssling (2nd cousin)",
    shortLabel: "Syssling",
    mean: 229,
    sd: 92,
    minCm: 41,
    maxCm: 592,
    generationStep: 3,
    branchHint: "Gemensamma gammelfar-/morföräldrar",
  },
  {
    id: "half_2c_2c1r",
    label: "Halvsyssling · Sysslingbarn (2C1R)",
    shortLabel: "Halvsyssling / Sysslingbarn",
    mean: 118,
    sd: 58,
    minCm: 18,
    maxCm: 334,
    generationStep: 4,
    branchHint: "Gammel-gammelfar-/morföräldragren",
  },
  {
    id: "third_cousin",
    label: "Brylling (3rd cousin)",
    shortLabel: "Brylling",
    mean: 73,
    sd: 44,
    minCm: 6,
    maxCm: 267,
    generationStep: 4,
    branchHint: "Gemensamma gammel-gammelfar-/morföräldrar",
  },
  {
    id: "distant_cousin",
    label: "Pyssling / Avlägsen släkting (4th+ cousin)",
    shortLabel: "Avlägsen (4th+)",
    mean: 28,
    sd: 22,
    minCm: 1,
    maxCm: 130,
    generationStep: 4,
    branchHint: "Djupare gren i trädet",
  },
];

function parseCm(val: string | number | undefined): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(",", ".").replace(/[^0-9.]/g, "");
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function gaussianWeight(cm: number, model: RelationModel): number {
  if (cm <= 0) return 0;
  // Ge viss vikt även strax utanför min/max med mjuk avklingning
  let rangePenalty = 1;
  if (cm < model.minCm) {
    const diff = model.minCm - cm;
    rangePenalty = Math.exp(-Math.pow(diff / Math.max(25, model.sd * 0.5), 2));
  } else if (cm > model.maxCm) {
    const diff = cm - model.maxCm;
    rangePenalty = Math.exp(-Math.pow(diff / Math.max(50, model.sd * 0.5), 2));
  }
  const z = (cm - model.mean) / model.sd;
  const pdf = Math.exp(-0.5 * z * z);
  return Math.max(0.0001, pdf * rangePenalty);
}

function computeHypotheses(cmValues: number[]) {
  const valid = cmValues.filter((v) => v > 0);
  if (valid.length === 0) return [];

  const avgCm = valid.reduce((a, b) => a + b, 0) / valid.length;

  const rawScores = RELATION_MODELS.map((model) => {
    // Kombinera sannolikheter över valda matchningar (vid grupp/ICW)
    const combined = valid.reduce((acc, c) => acc * gaussianWeight(c, model), 1);
    return { model, raw: combined };
  });

  const total = rawScores.reduce((acc, item) => acc + item.raw, 0) || 1;

  return rawScores
    .map((item) => ({
      ...item.model,
      probability: (item.raw / total) * 100,
      avgCm,
    }))
    .sort((a, b) => b.probability - a.probability);
}

export default function DnaPainterClient() {
  const [matches, setMatches] = useState<DnaMatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [onlyWithCm, setOnlyWithCm] = useState(true);
  const [sortBy, setSortBy] = useState<"cm_desc" | "cm_asc" | "name">("cm_desc");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [groupIds, setGroupIds] = useState<number[]>([]);
  const [panelTab, setPanelTab] = useState<"tree" | "chromosomes">("tree");

  useEffect(() => {
    let active = true;

    async function loadFromPersonakter() {
      setLoading(true);
      setErrorMsg(null);

      const sb = getSupabase();
      if (!sb) {
        setErrorMsg(supabaseConfigError || "Kunde inte ansluta till Supabase.");
        setLoading(false);
        return;
      }

      const { data, error } = await sb
        .from("potatiskord_personakter")
        .select("id, data")
        .order("id", { ascending: true });

      if (!active) return;

      if (error) {
        setErrorMsg(error.message);
        setLoading(false);
        return;
      }

      const rows: DnaMatchRow[] = (data ?? []).map((row: { id: number; data: PersonaktData }) => {
        const d = row.data ?? ({} as PersonaktData);
        const fullName =
          d.visningsnamn?.trim() ||
          [d.fnamn, d.enamn].filter(Boolean).join(" ").trim() ||
          `Person #${row.id}`;

        const cm = parseCm(d.totalCm ?? d.delatCm);

        return {
          id: d.id ?? row.id,
          personId: d.personId || `SN-${String(row.id).padStart(4, "0")}`,
          name: fullName,
          kitId: d.kitId || "—",
          testTyp: d.testTyp || "Autosomal (auDNA)",
          cm,
          segment: typeof d.segment === "number" ? d.segment : null,
          longestCm: typeof d.langstaSegmentCm === "number" ? d.langstaSegmentCm : null,
          icw: typeof d.icw === "number" ? d.icw : null,
          estimatedRelation: d.uppskattadRelation || "",
          tradNamn: d.tradNamn || "",
        };
      });

      setMatches(rows);
      if (rows.length > 0) {
        const firstWithCm = rows.find((r) => r.cm > 0) ?? rows[0];
        setSelectedId(firstWithCm.id);
      }
      setLoading(false);
    }

    loadFromPersonakter();
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return matches
      .filter((m) => (!onlyWithCm ? true : m.cm > 0))
      .filter((m) => {
        if (!q) return true;
        return (
          m.name.toLowerCase().includes(q) ||
          m.personId.toLowerCase().includes(q) ||
          m.kitId.toLowerCase().includes(q) ||
          m.tradNamn.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === "cm_desc") return b.cm - a.cm;
        if (sortBy === "cm_asc") return a.cm - b.cm;
        return a.name.localeCompare(b.name, "sv");
      });
  }, [matches, onlyWithCm, search, sortBy]);

  const selectedMatch = useMemo(
    () => filtered.find((m) => m.id === selectedId) ?? filtered[0] ?? null,
    [filtered, selectedId]
  );

  const toggleGroupId = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setGroupIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const activeGroupMatches = useMemo(() => {
    if (groupIds.length > 0) {
      return matches.filter((m) => groupIds.includes(m.id) && m.cm > 0);
    }
    return selectedMatch && selectedMatch.cm > 0 ? [selectedMatch] : [];
  }, [groupIds, matches, selectedMatch]);

  const hypotheses = useMemo(
    () => computeHypotheses(activeGroupMatches.map((m) => m.cm)),
    [activeGroupMatches]
  );

  const topHypothesis = hypotheses[0] ?? null;

  const maxCm = useMemo(() => {
    const highest = matches.reduce((acc, m) => Math.max(acc, m.cm), 0);
    return highest > 0 ? highest : 3500;
  }, [matches]);

  // Hjälp för att färglägga hypotetiska noder i trädet baserat på sannolikhet
  const getNodeStyle = (ids: string[]) => {
    const prob = hypotheses
      .filter((h) => ids.includes(h.id))
      .reduce((acc, h) => acc + h.probability, 0);

    const intensity = Math.min(1, prob / 65);
    const active = prob >= 8;

    return {
      prob,
      active,
      style: {
        border: active ? "2px solid #0e7490" : "1px solid var(--border, #d0d7de)",
        background: active
          ? `rgba(14, 116, 144, ${0.1 + intensity * 0.25})`
          : "rgba(127, 127, 127, 0.05)",
        fontWeight: active ? 600 : 400,
      } as React.CSSProperties,
    };
  };

  return (
    <div className="app-shell">
      <Topbar />

      <main style={{ maxWidth: 1280, margin: "0 auto", padding: "24px 20px" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            gap: 16,
            flexWrap: "wrap",
            marginBottom: 20,
          }}
        >
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>
              DNA Painter · Hypotetisk släktträdskarta
            </h1>
            <p style={{ margin: "4px 0 0", opacity: 0.75, fontSize: 14 }}>
              Läser Totalt cM från sektion 06 i personakter och beräknar sannolika positioner i ett hypotetiskt träd.
            </p>
          </div>
          <div style={{ display: "flex", gap: 12, alignItems: "center", fontSize: 13 }}>
            {groupIds.length > 0 && (
              <button
                type="button"
                onClick={() => setGroupIds([])}
                style={{
                  padding: "5px 10px",
                  borderRadius: 6,
                  border: "1px solid var(--border, #d0d7de)",
                  cursor: "pointer",
                }}
              >
                Rensa grupp ({groupIds.length})
              </button>
            )}
            <span style={{ opacity: 0.8 }}>
              Visar <b>{filtered.length}</b> av <b>{matches.length}</b> personakter
            </span>
          </div>
        </div>

        {/* Filterrad */}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginBottom: 18 }}>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Sök namn, SN-ID, kit-ID eller träd…"
            style={{
              padding: "8px 12px",
              borderRadius: 6,
              border: "1px solid var(--border, #d0d7de)",
              minWidth: 260,
            }}
          />

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "cm_desc" | "cm_asc" | "name")}
            style={{ padding: "8px 12px", borderRadius: 6, border: "1px solid var(--border, #d0d7de)" }}
          >
            <option value="cm_desc">Högst cM först</option>
            <option value="cm_asc">Lägst cM först</option>
            <option value="name">Namn A–Ö</option>
          </select>

          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={onlyWithCm}
              onChange={(e) => setOnlyWithCm(e.target.checked)}
            />
            Visa endast personakter med cM &gt; 0
          </label>
        </div>

        {errorMsg && (
          <div style={{ padding: 12, borderRadius: 6, background: "#fee2e2", color: "#991b1b", marginBottom: 16 }}>
            Fel vid hämtning: {errorMsg}
          </div>
        )}

        {loading ? (
          <p>Läser in DNA-värden från personakter…</p>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 24, border: "1px solid var(--border, #d0d7de)", borderRadius: 8 }}>
            <p style={{ margin: 0 }}>
              Inga personakter matchade filtret. Fyll i <b>Totalt cM</b> under sektion <b>06 DNA &amp; kluster</b> i en
              personakt så dyker den upp här automatiskt.
            </p>
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(0, 1.35fr) minmax(340px, 1fr)",
              gap: 20,
              alignItems: "start",
            }}
          >
            {/* Vänster: Matchlista */}
            <div style={{ border: "1px solid var(--border, #d0d7de)", borderRadius: 8, overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <thead>
                  <tr
                    style={{
                      textAlign: "left",
                      borderBottom: "1px solid var(--border, #d0d7de)",
                      background: "rgba(127,127,127,0.06)",
                    }}
                  >
                    <th style={{ padding: "10px 8px 10px 12px", width: 32 }} title="Jämför flera i grupp">
                      Grupp
                    </th>
                    <th style={{ padding: "10px 12px" }}>Person</th>
                    <th style={{ padding: "10px 12px" }}>Totalt cM</th>
                    <th style={{ padding: "10px 12px" }}>Topphypotes</th>
                    <th style={{ padding: "10px 12px" }}>Akt</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((m) => {
                    const isSelected = selectedMatch?.id === m.id;
                    const inGroup = groupIds.includes(m.id);
                    const pct = Math.min(100, Math.round((m.cm / maxCm) * 100));
                    const rowTop = computeHypotheses([m.cm])[0];

                    return (
                      <tr
                        key={m.id}
                        onClick={() => setSelectedId(m.id)}
                        style={{
                          cursor: "pointer",
                          borderBottom: "1px solid var(--border, #e5e7eb)",
                          background: isSelected ? "rgba(14, 116, 144, 0.09)" : "transparent",
                        }}
                      >
                        <td style={{ padding: "10px 8px 10px 12px" }} onClick={(e) => toggleGroupId(m.id, e)}>
                          <input
                            type="checkbox"
                            checked={inGroup}
                            onChange={() => {}}
                            aria-label={`Lägg till ${m.name} i grupp`}
                          />
                        </td>
                        <td style={{ padding: "10px 12px" }}>
                          <div style={{ fontWeight: 600 }}>{m.name}</div>
                          <div style={{ fontSize: 12, opacity: 0.7 }}>
                            {m.personId} · Kit {m.kitId}
                            {m.icw !== null ? ` · ICW ${m.icw}` : ""}
                          </div>
                        </td>
                        <td style={{ padding: "10px 12px", fontFamily: "monospace", whiteSpace: "nowrap" }}>
                          <div>
                            <b>{m.cm.toFixed(1)} cM</b>
                          </div>
                          <div
                            style={{
                              height: 4,
                              width: 84,
                              background: "rgba(127,127,127,0.2)",
                              borderRadius: 2,
                              marginTop: 4,
                            }}
                          >
                            <div
                              style={{
                                height: "100%",
                                width: `${pct}%`,
                                background: "#0e7490",
                                borderRadius: 2,
                              }}
                            />
                          </div>
                        </td>
                        <td style={{ padding: "10px 12px", fontSize: 13 }}>
                          {rowTop ? (
                            <div>
                              <b>{rowTop.shortLabel}</b>{" "}
                              <span style={{ opacity: 0.75 }}>({Math.round(rowTop.probability)} %)</span>
                            </div>
                          ) : (
                            "—"
                          )}
                          {m.estimatedRelation && (
                            <div style={{ fontSize: 11, opacity: 0.65 }}>Akt: {m.estimatedRelation}</div>
                          )}
                        </td>
                        <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                          <Link href="/persons" style={{ textDecoration: "underline", fontSize: 13 }}>
                            Öppna
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Höger: Hypotetisk släktträdskarta */}
            <aside style={{ border: "1px solid var(--border, #d0d7de)", borderRadius: 8, padding: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 12 }}>
                <div>
                  <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.6, opacity: 0.65 }}>
                    {groupIds.length > 0 ? `Gruppanalys (${activeGroupMatches.length} pers)` : "Hypotetisk karta"}
                  </div>
                  <h2 style={{ fontSize: 17, margin: "2px 0 0" }}>
                    {groupIds.length > 0
                      ? activeGroupMatches.map((g) => g.name).join(", ")
                      : selectedMatch?.name ?? "Ingen vald"}
                  </h2>
                </div>

                <div style={{ display: "inline-flex", border: "1px solid var(--border, #d0d7de)", borderRadius: 6, overflow: "hidden" }}>
                  <button
                    type="button"
                    onClick={() => setPanelTab("tree")}
                    style={{
                      padding: "5px 10px",
                      fontSize: 12,
                      border: "none",
                      cursor: "pointer",
                      background: panelTab === "tree" ? "rgba(14, 116, 144, 0.16)" : "transparent",
                      fontWeight: panelTab === "tree" ? 600 : 400,
                    }}
                  >
                    Hypotetiskt träd
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanelTab("chromosomes")}
                    style={{
                      padding: "5px 10px",
                      fontSize: 12,
                      border: "none",
                      cursor: "pointer",
                      background: panelTab === "chromosomes" ? "rgba(14, 116, 144, 0.16)" : "transparent",
                      fontWeight: panelTab === "chromosomes" ? 600 : 400,
                    }}
                  >
                    Segment / 22 chr
                  </button>
                </div>
              </div>

              {topHypothesis && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 6,
                    background: "rgba(14, 116, 144, 0.08)",
                    border: "1px solid rgba(14, 116, 144, 0.25)",
                    marginBottom: 14,
                  }}
                >
                  <div style={{ fontSize: 12, opacity: 0.75 }}>
                    Mest sannolik hypotetisk position (snitt {topHypothesis.avgCm.toFixed(1)} cM)
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>
                    {topHypothesis.label} · ~{Math.round(topHypothesis.probability)} %
                  </div>
                  <div style={{ fontSize: 12, opacity: 0.8, marginTop: 2 }}>{topHypothesis.branchHint}</div>
                </div>
              )}

              {panelTab === "tree" ? (
                <>
                  {/* Visuellt hypotetiskt träd */}
                  <div style={{ marginBottom: 16 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
                      Hypotetisk grenkarta (aktiverade positioner)
                    </div>

                    {(() => {
                      const g3 = getNodeStyle(["half_2c_2c1r", "third_cousin", "distant_cousin"]);
                      const g2 = getNodeStyle(["half_cousin_1c1r", "second_cousin"]);
                      const g1 = getNodeStyle(["grand_aunt_uncle_half_sib", "first_cousin"]);
                      const g0 = getNodeStyle(["parent_child", "full_sibling"]);

                      return (
                        <div style={{ display: "grid", gap: 8 }}>
                          {/* Nivå 3: Gammelföräldrar / 2C-gren */}
                          <div style={{ ...g3.style, padding: "8px 10px", borderRadius: 6 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                              <span>Gammelfar-/morföräldragren (Syssling / Brylling)</span>
                              <b>{Math.round(g3.prob)} %</b>
                            </div>
                          </div>

                          {/* Nivå 2: Mor-/Farföräldragren */}
                          <div style={{ ...g2.style, padding: "8px 10px", borderRadius: 6, marginLeft: 12 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                              <span>Far-/Morföräldragren (Halvkusin / Kusin)</span>
                              <b>{Math.round(g2.prob)} %</b>
                            </div>
                          </div>

                          {/* Nivå 1: Föräldragren */}
                          <div style={{ ...g1.style, padding: "8px 10px", borderRadius: 6, marginLeft: 24 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                              <span>Föräldragren (Kusin / Faster·Farbror / Halvsyskon)</span>
                              <b>{Math.round(g1.prob)} %</b>
                            </div>
                          </div>

                          {/* Nivå 0: Egen generation / Direkt */}
                          <div style={{ ...g0.style, padding: "8px 10px", borderRadius: 6, marginLeft: 36 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                              <span>Egen linje / Direkt (Helsyskon / Förälder·Barn)</span>
                              <b>{Math.round(g0.prob)} %</b>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Sannolikhetsfördelning */}
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
                      Hypotesrankning utifrån delat cM
                    </div>
                    <div style={{ display: "grid", gap: 8 }}>
                      {hypotheses
                        .filter((h) => h.probability >= 1)
                        .slice(0, 5)
                        .map((h) => (
                          <div key={h.id}>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 2 }}>
                              <span>{h.shortLabel}</span>
                              <b>{h.probability.toFixed(1)} %</b>
                            </div>
                            <div style={{ height: 6, background: "rgba(127,127,127,0.18)", borderRadius: 3 }}>
                              <div
                                style={{
                                  height: "100%",
                                  width: `${Math.min(100, h.probability)}%`,
                                  background: "#0e7490",
                                  borderRadius: 3,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                </>
              ) : (
                /* Kromosom- och segmentvy (22 autosomer) */
                <div>
                  <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 10 }}>
                    Markerad match: <b>{selectedMatch?.segment ?? "—"}</b> segment · Längsta segment:{" "}
                    <b>{selectedMatch?.longestCm ? `${selectedMatch.longestCm} cM` : "—"}</b>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
                    {Array.from({ length: 22 }, (_, idx) => idx + 1).map((chr) => {
                      const segCount = selectedMatch?.segment ?? 0;
                      const hit = segCount >= chr || (selectedMatch?.cm ?? 0) >= chr * 12;
                      return (
                        <div
                          key={chr}
                          style={{
                            padding: "5px 8px",
                            borderRadius: 4,
                            fontSize: 11,
                            fontFamily: "monospace",
                            border: "1px solid var(--border, #d0d7de)",
                            background: hit ? "rgba(14, 116, 144, 0.14)" : "transparent",
                            display: "flex",
                            justifyContent: "space-between",
                          }}
                        >
                          <span>Chr {chr}</span>
                          <span>{hit ? "cM-träff" : "—"}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}