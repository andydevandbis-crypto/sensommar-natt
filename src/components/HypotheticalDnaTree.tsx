"use client";

import React, { useEffect, useMemo, useState } from "react";
import { getSupabase, supabaseConfigError } from "@/lib/supabaseClient";

interface PersonaktRecord {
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
  [key: string]: unknown;
}

interface RelationModel {
  id: string;
  label: string;
  shortLabel: string;
  mean: number;
  sd: number;
  minCm: number;
  maxCm: number;
  genRow: number; // 0 = ankare, 1 = föräldrar/1:a grad, 2 = mor-/farföräldrar/kusin, 3 = gammelföräldrar/syssling, 4 = 3C+
  solidLink: boolean;
}

const MODELS: RelationModel[] = [
  { id: "parent_child", label: "Förälder / Barn", shortLabel: "Förälder/Barn", mean: 3485, sd: 140, minCm: 2376, maxCm: 3720, genRow: 1, solidLink: true },
  { id: "full_sibling", label: "Helsyskon", shortLabel: "Helsyskon", mean: 2612, sd: 260, minCm: 1613, maxCm: 3488, genRow: 1, solidLink: true },
  { id: "grand_aunt_uncle_half_sib", label: "Mor-/Farförälder · Halvsyskon · Faster/Farbror/Moster/Morbror", shortLabel: "2:a grad / Morbror·Faster", mean: 1750, sd: 340, minCm: 900, maxCm: 2450, genRow: 2, solidLink: false },
  { id: "first_cousin", label: "Kusin (1st cousin)", shortLabel: "Kusin", mean: 866, sd: 190, minCm: 396, maxCm: 1397, genRow: 2, solidLink: false },
  { id: "half_cousin_1c1r", label: "Halvkusin · Kusinbarn (1C1R)", shortLabel: "Halvkusin / Kusinbarn", mean: 433, sd: 135, minCm: 137, maxCm: 880, genRow: 3, solidLink: false },
  { id: "second_cousin", label: "Syssling (2nd cousin)", shortLabel: "Syssling", mean: 229, sd: 92, minCm: 41, maxCm: 592, genRow: 3, solidLink: false },
  { id: "half_2c_2c1r", label: "Halvsyssling · Sysslingbarn (2C1R)", shortLabel: "Halvsyssling / Sysslingbarn", mean: 118, sd: 58, minCm: 18, maxCm: 334, genRow: 4, solidLink: false },
  { id: "third_cousin", label: "Brylling (3rd cousin)", shortLabel: "Brylling", mean: 73, sd: 44, minCm: 6, maxCm: 267, genRow: 4, solidLink: false },
  { id: "distant_cousin", label: "Avlägsen släkting (4th+ cousin)", shortLabel: "Avlägsen (4th+)", mean: 28, sd: 22, minCm: 1, maxCm: 130, genRow: 4, solidLink: false },
];

function parseCm(val: string | number | undefined): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(",", ".").replace(/[^0-9.]/g, "");
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function calcProbabilities(cm: number) {
  if (cm <= 0) return [];
  const scored = MODELS.map((m) => {
    let penalty = 1;
    if (cm < m.minCm) penalty = Math.exp(-Math.pow((m.minCm - cm) / Math.max(25, m.sd * 0.5), 2));
    else if (cm > m.maxCm) penalty = Math.exp(-Math.pow((cm - m.maxCm) / Math.max(50, m.sd * 0.5), 2));
    const z = (cm - m.mean) / m.sd;
    const raw = Math.max(0.0001, Math.exp(-0.5 * z * z) * penalty);
    return { ...m, raw };
  });
  const sum = scored.reduce((a, b) => a + b.raw, 0) || 1;
  return scored
    .map((s) => ({ ...s, prob: (s.raw / sum) * 100 }))
    .sort((a, b) => b.prob - a.prob);
}

interface AutoMapNode {
  id: string;
  recordId: number;
  name: string;
  cm: number;
  topLabel: string;
  topProb: number;
  genRow: number;
  x: number;
  y: number;
  solidLink: boolean;
}

export function HypotheticalDnaTree({
  focusPersonName,
}: {
  focusPersonName?: string;
}) {
  const [records, setRecords] = useState<PersonaktRecord[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [totalCmInput, setTotalCmInput] = useState("");
  const [segmentInput, setSegmentInput] = useState("");
  const [longestInput, setLongestInput] = useState("");
  const [icwInput, setIcwInput] = useState("");
  const [relationInput, setRelationInput] = useState("");
  const [treeNameInput, setTreeNameInput] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      const sb = getSupabase();
      if (!sb) {
        setStatusMsg(typeof supabaseConfigError === "function" ? supabaseConfigError() : "Supabase saknas.");
        setLoading(false);
        return;
      }
      const { data, error } = await sb
        .from("potatiskord_personakter")
        .select("id, data")
        .order("id", { ascending: true });

      if (!active) return;
      if (error) {
        setStatusMsg(error.message);
        setLoading(false);
        return;
      }

      const list: PersonaktRecord[] = (data ?? []).map((row: { id: number; data: PersonaktRecord }) => ({
        ...(row.data ?? {}),
        id: row.data?.id ?? row.id,
      }));
      setRecords(list);
      const firstMatch = list.find((r) => parseCm(r.totalCm ?? r.delatCm) > 0) ?? list[0];
      if (firstMatch) setSelectedId(firstMatch.id);
      setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const displayName = (r: PersonaktRecord) =>
    r.visningsnamn?.trim() || [r.fnamn, r.enamn].filter(Boolean).join(" ").trim() || `Person #${r.id}`;

  const selectedRecord = useMemo(
    () => records.find((r) => r.id === selectedId) ?? null,
    [records, selectedId]
  );

  useEffect(() => {
    if (!selectedRecord) return;
    setTotalCmInput(String(selectedRecord.totalCm ?? selectedRecord.delatCm ?? ""));
    setSegmentInput(selectedRecord.segment !== undefined ? String(selectedRecord.segment) : "");
    setLongestInput(selectedRecord.langstaSegmentCm !== undefined ? String(selectedRecord.langstaSegmentCm) : "");
    setIcwInput(selectedRecord.icw !== undefined ? String(selectedRecord.icw) : "");
    setRelationInput(selectedRecord.uppskattadRelation ?? "");
    setTreeNameInput(selectedRecord.tradNamn ?? "");
    setStatusMsg(null);
  }, [selectedRecord]);

  // Automatiskt genererade hypotetiska noder från alla personakter med cM > 0
  const autoMap = useMemo(() => {
    const withCm = records
      .map((r) => {
        const cm = r.id === selectedRecord?.id ? parseCm(totalCmInput) : parseCm(r.totalCm ?? r.delatCm);
        const top = calcProbabilities(cm)[0];
        return { r, cm, top };
      })
      .filter((item) => item.cm > 0 && item.top);

    const byRow: Record<number, typeof withCm> = { 1: [], 2: [], 3: [], 4: [] };
    for (const item of withCm) {
      const row = item.top!.genRow;
      if (byRow[row]) byRow[row].push(item);
    }

    const rowY: Record<number, number> = { 4: 26, 3: 98, 2: 170, 1: 242 };
    const nodes: AutoMapNode[] = [];

    ([4, 3, 2, 1] as const).forEach((row) => {
      const items = byRow[row];
      const count = items.length;
      if (count === 0) return;
      const span = 620;
      const step = span / (count + 1);
      items.forEach((entry, idx) => {
        const x = Math.round(50 + step * (idx + 1) - 70);
        nodes.push({
          id: `auto-${entry.r.id}`,
          recordId: entry.r.id,
          name: displayName(entry.r),
          cm: entry.cm,
          topLabel: entry.top!.shortLabel,
          topProb: Math.round(entry.top!.prob),
          genRow: row,
          x: Math.max(16, Math.min(540, x)),
          y: rowY[row],
          solidLink: entry.top!.solidLink,
        });
      });
    });

    return nodes;
  }, [records, selectedRecord?.id, totalCmInput]);

  const anchorX = 350;
  const anchorY = 315;

  const currentCm = parseCm(totalCmInput);
  const probs = useMemo(() => calcProbabilities(currentCm), [currentCm]);

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord) return;
    setSaving(true);
    setStatusMsg(null);

    const sb = getSupabase();
    if (!sb) {
      setStatusMsg(typeof supabaseConfigError === "function" ? supabaseConfigError() : "Supabase saknas.");
      setSaving(false);
      return;
    }

    const parsedSeg = segmentInput.trim() === "" ? undefined : Number(segmentInput);
    const parsedLong = longestInput.trim() === "" ? undefined : Number(longestInput.replace(",", "."));
    const parsedIcw = icwInput.trim() === "" ? undefined : Number(icwInput);

    const updatedData: PersonaktRecord = {
      ...selectedRecord,
      totalCm: totalCmInput.trim(),
      delatCm: currentCm,
      segment: Number.isFinite(parsedSeg) ? parsedSeg : selectedRecord.segment,
      langstaSegmentCm: Number.isFinite(parsedLong) ? parsedLong : selectedRecord.langstaSegmentCm,
      icw: Number.isFinite(parsedIcw) ? parsedIcw : selectedRecord.icw,
      uppskattadRelation: relationInput.trim(),
      tradNamn: treeNameInput.trim(),
      andrad: new Date().toISOString().slice(0, 16).replace("T", " "),
    };

    const { error } = await sb
      .from("potatiskord_personakter")
      .upsert({
        id: selectedRecord.id,
        data: updatedData,
        updated_at: new Date().toISOString(),
      });

    setSaving(false);
    if (error) {
      setStatusMsg(`Kunde inte spara: ${error.message}`);
      return;
    }

    setRecords((prev) => prev.map((r) => (r.id === selectedRecord.id ? updatedData : r)));
    setStatusMsg("Sparat till personakten i databasen.");
  };

  return (
    <section
      style={{
        marginTop: 24,
        border: "1px solid var(--border, #d0d7de)",
        borderRadius: 10,
        padding: 18,
        background: "rgba(127, 127, 127, 0.03)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>
            Automatisk hypotetisk karta &amp; DNA-redigering
          </h2>
          <p style={{ margin: "3px 0 0", fontSize: 13, opacity: 0.75 }}>
            Genereras automatiskt från alla personakter med Totalt cM. Klicka på en nod i kartan för att redigera den.
          </p>
        </div>

        <label style={{ fontSize: 13 }}>
          Markerad personakt:{" "}
          <select
            value={selectedId ?? ""}
            onChange={(e) => setSelectedId(Number(e.target.value))}
            style={{ padding: "6px 10px", borderRadius: 6, border: "1px solid var(--border, #c8c8c8)" }}
          >
            {records.map((r) => (
              <option key={r.id} value={r.id}>
                {displayName(r)} ({parseCm(r.totalCm ?? r.delatCm).toFixed(1)} cM)
              </option>
            ))}
          </select>
        </label>
      </div>

      {loading ? (
        <p style={{ fontSize: 14 }}>Genererar hypotetisk karta från personakter…</p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.5fr) minmax(300px, 1fr)", gap: 18, alignItems: "start" }}>
          {/* Vänster: Automatiskt genererad SVG-karta */}
          <div>
            <div style={{ border: "1px solid var(--border, #d0d7de)", borderRadius: 8, padding: 10, background: "rgba(255,255,255,0.5)" }}>
              <svg viewBox="0 0 700 365" style={{ width: "100%", height: "auto", display: "block" }}>
                {/* Kopplingslinjer från automatiska noder mot ankare */}
                {autoMap.map((node) => {
                  const nx = node.x + 70;
                  const ny = node.y + 46;
                  const isSel = node.recordId === selectedId;
                  return (
                    <line
                      key={`line-${node.id}`}
                      x1={nx}
                      y1={ny}
                      x2={anchorX}
                      y2={anchorY}
                      stroke={isSel ? "#0e7490" : "#94a3b8"}
                      strokeWidth={isSel ? 2.4 : 1.4}
                      strokeDasharray={node.solidLink ? undefined : "4 3"}
                    />
                  );
                })}

                {/* Genererade hypotetiska matchningsnoder */}
                {autoMap.map((node) => {
                  const isSel = node.recordId === selectedId;
                  return (
                    <g
                      key={node.id}
                      onClick={() => setSelectedId(node.recordId)}
                      style={{ cursor: "pointer" }}
                    >
                      <rect
                        x={node.x}
                        y={node.y}
                        width="140"
                        height="46"
                        rx="7"
                        fill={isSel ? "rgba(14,116,144,0.18)" : "#ffffff"}
                        stroke={isSel ? "#0e7490" : "#64748b"}
                        strokeWidth={isSel ? 2.2 : 1.2}
                      />
                      <text x={node.x + 8} y={node.y + 16} fontSize="10.5" fontWeight="700" fill="#0f172a">
                        {node.name.length > 18 ? `${node.name.slice(0, 17)}…` : node.name}
                      </text>
                      <text x={node.x + 8} y={node.y + 29} fontSize="9.5" fill="#0e7490" fontWeight="600">
                        {node.cm.toFixed(1)} cM · {node.topProb}%
                      </text>
                      <text x={node.x + 8} y={node.y + 40} fontSize="9" fill="#475569">
                        {node.topLabel}
                      </text>
                    </g>
                  );
                })}

                {/* Ankarnod längst ner */}
                <rect
                  x={anchorX - 95}
                  y={anchorY}
                  width="190"
                  height="38"
                  rx="8"
                  fill="rgba(14,116,144,0.12)"
                  stroke="#0e7490"
                  strokeWidth="1.8"
                />
                <text x={anchorX} y={anchorY + 16} fontSize="11" fontWeight="700" textAnchor="middle" fill="#0f172a">
                  {focusPersonName || "Ankare / Testlinje"}
                </text>
                <text x={anchorX} y={anchorY + 29} fontSize="9.5" textAnchor="middle" fill="#334155">
                  {autoMap.length} automatiska DNA-noder
                </text>
              </svg>
            </div>

            {/* Sannolikhetslista för markerad person */}
            {probs.length > 0 && (
              <div style={{ marginTop: 12, display: "grid", gap: 6 }}>
                {probs.slice(0, 4).map((h) => (
                  <div key={h.id}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 2 }}>
                      <span>{h.label}</span>
                      <b>{h.prob.toFixed(1)} %</b>
                    </div>
                    <div style={{ height: 5, background: "rgba(127,127,127,0.18)", borderRadius: 3 }}>
                      <div
                        style={{
                          height: "100%",
                          width: `${Math.min(100, h.prob)}%`,
                          background: "#0e7490",
                          borderRadius: 3,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Höger: Redigera uppgifter */}
          {selectedRecord && (
            <form
              onSubmit={handleSaveRecord}
              style={{ border: "1px solid var(--border, #d0d7de)", borderRadius: 8, padding: 14, display: "grid", gap: 10 }}
            >
              <div style={{ fontWeight: 600, fontSize: 14 }}>
                Redigera DNA-uppgifter · {displayName(selectedRecord)}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <label style={{ fontSize: 12 }}>
                  Totalt cM
                  <input
                    type="text"
                    value={totalCmInput}
                    onChange={(e) => setTotalCmInput(e.target.value)}
                    style={{ width: "100%", height: 32, marginTop: 3, padding: "0 8px", border: "1px solid #c8c8c8", borderRadius: 5 }}
                  />
                </label>

                <label style={{ fontSize: 12 }}>
                  ICW
                  <input
                    type="number"
                    value={icwInput}
                    onChange={(e) => setIcwInput(e.target.value)}
                    style={{ width: "100%", height: 32, marginTop: 3, padding: "0 8px", border: "1px solid #c8c8c8", borderRadius: 5 }}
                  />
                </label>

                <label style={{ fontSize: 12 }}>
                  Segment
                  <input
                    type="number"
                    value={segmentInput}
                    onChange={(e) => setSegmentInput(e.target.value)}
                    style={{ width: "100%", height: 32, marginTop: 3, padding: "0 8px", border: "1px solid #c8c8c8", borderRadius: 5 }}
                  />
                </label>

                <label style={{ fontSize: 12 }}>
                  Längsta seg (cM)
                  <input
                    type="text"
                    value={longestInput}
                    onChange={(e) => setLongestInput(e.target.value)}
                    style={{ width: "100%", height: 32, marginTop: 3, padding: "0 8px", border: "1px solid #c8c8c8", borderRadius: 5 }}
                  />
                </label>
              </div>

              <label style={{ fontSize: 12 }}>
                Uppskattad relation
                <input
                  type="text"
                  value={relationInput}
                  onChange={(e) => setRelationInput(e.target.value)}
                  placeholder="t.ex. Syssling / 2nd cousin"
                  style={{ width: "100%", height: 32, marginTop: 3, padding: "0 8px", border: "1px solid #c8c8c8", borderRadius: 5 }}
                />
              </label>

              <label style={{ fontSize: 12 }}>
                Släktträd / gren
                <input
                  type="text"
                  value={treeNameInput}
                  onChange={(e) => setTreeNameInput(e.target.value)}
                  placeholder="t.ex. beronius"
                  style={{ width: "100%", height: 32, marginTop: 3, padding: "0 8px", border: "1px solid #c8c8c8", borderRadius: 5 }}
                />
              </label>

              <button
                type="submit"
                disabled={saving}
                style={{
                  height: 36,
                  borderRadius: 6,
                  border: "none",
                  background: "#0e7490",
                  color: "#fff",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {saving ? "Sparar…" : "Spara till personakt"}
              </button>

              {statusMsg && (
                <div style={{ fontSize: 12, padding: 8, borderRadius: 5, background: "rgba(14,116,144,0.09)" }}>
                  {statusMsg}
                </div>
              )}
            </form>
          )}
        </div>
      )}
    </section>
  );
}