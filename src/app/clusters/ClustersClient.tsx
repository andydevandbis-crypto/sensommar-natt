"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Topbar } from "@/components/Topbar";
import { formatRelationSv } from "@/lib/relationSv";
import { getSupabase, supabaseConfigError } from "@/lib/supabaseClient";
import type { ChecklistItem, ClusterStateItem, ClustersData } from "@/lib/types";


export default function ClustersClient({ initial }: { initial: ClustersData }) {
  const { project } = initial;
  const [clusters, setClusters] = useState<ClusterStateItem[]>(initial.clusters);
  const [checklist, setChecklist] = useState<ChecklistItem[]>(initial.checklist);
  const [saved, setSaved] = useState({ clusters: initial.clusters, checklist: initial.checklist });
  const [activeTab, setActiveTab] = useState<number>(
    initial.clusters.find((c) => !c.isKnown)?.id ?? initial.clusters[0]?.id ?? 1
  );
  const [statusNote, setStatusNote] = useState(initial.error ?? "Ändringar sparas i databasen när du klickar Spara");
  const [saving, setSaving] = useState(false);
  const kit = project?.kit ?? "";

  const activeCluster = useMemo(
    () => clusters.find((c) => c.id === activeTab) ?? clusters[0],
    [clusters, activeTab]
  );

  const namedCount = useMemo(
    () => clusters.filter((c) => !c.isKnown && c.foreslagenGren.trim().length > 0).length,
    [clusters]
  );

  const updateCluster = (id: number, patch: Partial<ClusterStateItem>) => {
    setClusters((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const next = { ...c, ...patch };
        if (patch.foreslagenGren !== undefined && !c.isKnown) {
          next.kopplingStatus = patch.foreslagenGren.trim() ? "Under utredning" : next.kopplingStatus;
        }
        return next;
      })
    );
  };

  const handleSave = async (asDraft: boolean) => {
    const sb = getSupabase();
    if (!sb) {
      setStatusNote(supabaseConfigError() ?? "Supabase saknas");
      return;
    }
    setSaving(true);
    const { error } = await sb.from("potatiskord_cluster_state").upsert({
      id: "default",
      clusters,
      checklist,
      updated_at: new Date().toISOString(),
    });
    setSaving(false);
    if (error) {
      setStatusNote(`Kunde inte spara: ${error.message}`);
      return;
    }
    setSaved({ clusters, checklist });
    const stamp = new Date().toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" });
    setStatusNote(asDraft ? `Utkast sparat (${stamp})` : `Klassificering sparad (${stamp})`);
  };

  const handleCancel = () => {
    setClusters(saved.clusters);
    setChecklist(saved.checklist);
    setStatusNote("Ändringar återställda från sparad version");
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify({ kit, clusters, checklist }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dna-kluster-${kit || "export"}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusNote(kit ? `Exporterade JSON för kit ${kit}` : "Exporterade JSON");
  };

  const toggleCheck = (id: string) => {
    setChecklist((prev) => prev.map((item) => (item.id === id ? { ...item, done: !item.done } : item)));
  };

  const topSurnames = (c: ClusterStateItem) =>
    [...c.surnames].sort((x, y) => y.antal - x.antal).slice(0, 2).map((s) => s.namn);

  const suggestBranch = (c: ClusterStateItem) => {
    const names = topSurnames(c);
    if (names.length > 0) {
      updateCluster(c.id, { foreslagenGren: `${names.join(" / ")} – gren`, konfidens: "Trolig" });
      setStatusNote(`Föreslog gren för ${c.kod}`);
    } else if (!c.foreslagenGren.trim()) {
      updateCluster(c.id, { foreslagenGren: `Gren ${c.kod} (behöver triangulering)` });
      setStatusNote(`Föreslog gren för ${c.kod}`);
    }
  };

  const unknownClusters = clusters.filter((c) => !c.isKnown);
  const matchesInUnknown = unknownClusters.reduce((sum, c) => sum + c.matchningar, 0);

  // Signaler härleds ur klusterdatan (tidigare hårdkodade texter)
  const signals = useMemo(() => {
    const out: { key: string; tab: number; ok: boolean; text: React.ReactNode; action: string }[] = [];
    for (const c of clusters.filter((x) => !x.isKnown)) {
      const top = [...c.surnames].sort((a, b) => b.antal - a.antal)[0];
      if (top && top.antal >= 3) {
        out.push({ key: `sn-${c.id}`, tab: c.id, ok: false, action: `Visa ${top.namn}-matchningar`,
          text: <><b>{top.namn} × {top.antal}</b> i {c.kod} – starkast signal om gren.</> });
      }
      const seen = new Map<string, number>();
      for (const m of c.topMatches) {
        const k = `${m.namn}|${m.delatCm}`;
        seen.set(k, (seen.get(k) ?? 0) + 1);
      }
      const dup = [...seen.entries()].find(([, n]) => n > 1);
      if (dup) {
        out.push({ key: `dup-${c.id}`, tab: c.id, ok: true, action: "Granska",
          text: <><b>{dup[0].split("|")[0]}</b> förekommer flera gånger med identisk cM i {c.kod}. Möjlig dubblett – kontrollera.</> });
      }
    }
    const small = clusters.filter((c) => !c.isKnown && c.matchningar <= 5);
    if (small.length > 0) {
      out.push({ key: "small", tab: small[0].id, ok: false, action: "Visa metod",
        text: <>{small.map((c) => c.kod).join(" och ")} har <b>få matchningar</b> ({small.map((c) => c.matchningar).join(" / ")}). Triangulering rekommenderas innan gren namnges.</> });
    }
    return out;
  }, [clusters]);

  if (!activeCluster) {
    return (
      <>
        <Topbar />
        <main style={{ padding: "2rem" }}>
          <h1>DNA-kluster</h1>
          <p>{initial.error ?? "Ingen klusterdata hittades. Kör supabase/schema.sql och supabase/seed_app_data.sql."}</p>
        </main>
      </>
    );
  }

  return (
    <>
      <Topbar />

      <div className="dk-subbar">
        <div className="dk-crumb">
          Personakter<span className="dk-sep">/</span>{project?.test_person_name ?? "—"}<span className="dk-sep">/</span>
          <b>DNA-kluster</b>
        </div>
        {kit && <span className="dk-pill dk-pill--dna">Kit {kit}</span>}
        {project?.run_date && <span className="dk-pill">AutoClusters · {project.run_date}</span>}
        <span className="dk-spacer" />
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <button type="button" className="dk-btn" onClick={handleExport}>Exportera</button>
          <button type="button" className="dk-btn dk-btn-primary" onClick={() => handleSave(false)} disabled={saving}>
            {saving ? "Sparar…" : "Spara klassificering"}
          </button>
        </div>
        <span className="dk-mono dk-muted">{project?.matches_total ?? 0} matchningar · {clusters.length} kluster</span>
      </div>

      <div className="dk-layout">
        <main className="dk-main">
          {/* 01 KLUSTERÖVERSIKT */}
          <section className="dk-section">
            <div className="dk-section-head">
              <div className="dk-section-num">01</div>
              <h2 className="dk-section-title">Klusteröversikt</h2>
            </div>
            <p className="dk-section-desc">
              Kluster 1 är en känd gren och behandlas som referens. Analys och arbete sker i kluster 2, 3 och 4.
            </p>

            <div className="dk-cluster-grid">
              {clusters.map((c) => (
                <div
                  key={c.id}
                  onClick={() => setActiveTab(c.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") setActiveTab(c.id);
                  }}
                  className={`dk-cluster-card ${c.isKnown ? "is-known" : ""}`}
                >
                  <div className="dk-cluster-card-top">
                    <span className="dk-cluster-card-num">{c.kod}</span>
                    <span className="dk-cluster-card-name">
                      {c.foreslagenGren.trim() ? c.foreslagenGren : c.kortNamn}
                    </span>
                    <span className="dk-cluster-card-status">{c.statusTag}</span>
                  </div>
                  <div className="dk-cluster-card-stat">
                    <span>Matchningar</span>
                    <b className="dk-mono">{c.matchningar}</b>
                  </div>
                  <div className="dk-cluster-card-stat">
                    <span>cM-spann</span>
                    <b className="dk-mono">{c.cmSpann}</b>
                  </div>
                  <div className="dk-cluster-card-bar">
                    <i style={{ width: `${c.barPct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 02 KLUSTERDETALJ */}
          <section className="dk-section">
            <div className="dk-section-head">
              <div className="dk-section-num">02</div>
              <h2 className="dk-section-title">Klusterdetalj</h2>
            </div>
            <p className="dk-section-desc">
              Toppmatchningar sorterade efter delad cM. Klicka på en matchning för att öppna den hos MyHeritage.
            </p>

            <div className="dk-tabs" role="tablist">
              {clusters.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === c.id}
                  onClick={() => setActiveTab(c.id)}
                  className={`dk-tab ${activeTab === c.id ? "is-active" : ""}`}
                >
                  Kluster {c.id} <span className="dk-tab-count">{c.matchningar}</span>
                  {c.isKnown && <span className="dk-tab-badge">Känd</span>}
                </button>
              ))}
            </div>

            {activeCluster && (
              <div className="dk-cluster-panel">
                <div className="dk-cluster-panel-head">
                  <div>
                    <h3 className="dk-cluster-panel-title">
                      Kluster {activeCluster.id} —{" "}
                      {activeCluster.foreslagenGren.trim()
                        ? activeCluster.foreslagenGren
                        : activeCluster.isKnown
                        ? "Känd gren"
                        : "Ej namngivet"}
                    </h3>
                    <p className="dk-cluster-panel-meta">{activeCluster.beskrivning}</p>
                  </div>
                  <div className="dk-cluster-actions">
                    {!activeCluster.isKnown && (
                      <button type="button" className="dk-btn" onClick={() => suggestBranch(activeCluster)}>
                        Föreslå gren
                      </button>
                    )}
                    <Link href="/tree" className="dk-btn">
                      Visa i träd
                    </Link>
                  </div>
                </div>

                <div className="dk-stats-row">
                  <div className="dk-stat">
                    <div className="dk-stat-label">Matchningar</div>
                    <div className="dk-stat-value">{activeCluster.matchningar}</div>
                  </div>
                  <div className="dk-stat">
                    <div className="dk-stat-label">cM-spann</div>
                    <div className="dk-stat-value">{activeCluster.cmSpann.replace(/s+/g, "")}</div>
                  </div>
                  {activeCluster.medianCm ? (
                    <div className="dk-stat">
                      <div className="dk-stat-label">Median cM</div>
                      <div className="dk-stat-value">{activeCluster.medianCm}</div>
                    </div>
                  ) : (
                    <div className="dk-stat">
                      <div className="dk-stat-label">Status</div>
                      <div className="dk-stat-value" style={{ fontSize: "13px", fontFamily: "inherit" }}>
                        Känd
                      </div>
                    </div>
                  )}
                  <div className="dk-stat">
                    <div className="dk-stat-label">Största segment</div>
                    <div className="dk-stat-value">
                      {activeCluster.maxSegment}
                      <small>cM</small>
                    </div>
                  </div>
                </div>

                {activeCluster.topMatches.length > 0 && (
                  <>
                    <h4 className="dk-subhead">
                      {activeCluster.id === 2 ? "Topp 10 matchningar" : "Matchningar i kluster"}
                    </h4>
                    <div className="dk-table-wrap">
                      <table className="dk-table">
                        <thead>
                          <tr>
                            <th>Namn</th>
                            <th className="dk-right">Delad cM</th>
                            <th className="dk-right">Största segment</th>
                            <th>MyHeritage-relation</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {activeCluster.topMatches.map((m) => (
                            <tr key={m.namn}>
                              <td>{m.namn}</td>
                              <td className="dk-right dk-mono">{m.delatCm.toFixed(1).replace(".", ",")}</td>
                              <td className="dk-right dk-mono">{m.maxSegmentCm.toFixed(1).replace(".", ",")}</td>
                              <td className="dk-muted">{formatRelationSv(undefined, m.relation)}</td>
                              <td className="dk-right">
                                <Link href="/persons" className="dk-btn-ghost" style={{ textDecoration: "none" }}>
                                  Öppna
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}

                {activeCluster.surnames.length > 0 && (
                  <>
                    <h4 className="dk-subhead" style={{ marginTop: "24px" }}>
                      Efternamnsfördelning (topp)
                    </h4>
                    <ul className="dk-surname-list">
                      {activeCluster.surnames.map((s) => (
                        <li key={s.namn} className="dk-surname-item">
                          <span className="dk-surname-name">{s.namn}</span>
                          <span className="dk-surname-bar">
                            <i style={{ width: `${s.pct}%` }} />
                          </span>
                          <span className="dk-surname-count">{s.antal}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                {!activeCluster.isKnown && (
                  <>
                    <div className="dk-form-grid">
                      <div className="dk-field">
                        <label htmlFor={`gren-${activeCluster.id}`}>Föreslagen gren</label>
                        <input
                          id={`gren-${activeCluster.id}`}
                          type="text"
                          value={activeCluster.foreslagenGren}
                          placeholder={
                            activeCluster.id === 2
                              ? `T.ex. ${topSurnames(activeCluster).join(" / ") || "Efternamn"} – gren`
                              : "Namnge gren eller markera som osäker"
                          }
                          onChange={(e) => updateCluster(activeCluster.id, { foreslagenGren: e.target.value })}
                        />
                      </div>
                      <div className="dk-field">
                        <label htmlFor={`konf-${activeCluster.id}`}>Konfidens</label>
                        <select
                          id={`konf-${activeCluster.id}`}
                          value={activeCluster.konfidens}
                          onChange={(e) =>
                            updateCluster(activeCluster.id, {
                              konfidens: e.target.value as ClusterStateItem["konfidens"],
                            })
                          }
                        >
                          <option value="Osäker">Osäker</option>
                          <option value="Trolig">Trolig</option>
                          <option value="Säker">Säker</option>
                        </select>
                      </div>
                    </div>

                    {activeCluster.id === 2 && (
                      <div className="dk-field">
                        <label htmlFor="k2-anteckning">Anteckning</label>
                        <textarea
                          id="k2-anteckning"
                          value={activeCluster.anteckning}
                          placeholder="Hypotes, nästa steg, källor att kontrollera…"
                          onChange={(e) => updateCluster(2, { anteckning: e.target.value })}
                        />
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </section>

          {/* 03 KOPPLING TILL PERSONAKTER */}
          <section className="dk-section">
            <div className="dk-section-head">
              <div className="dk-section-num">03</div>
              <h2 className="dk-section-title">Koppling till personakter</h2>
            </div>
            <p className="dk-section-desc">
              Koppla varje kluster till en personakt eller en föreslagen gren. Kopplingen används för att verifiera kluster mot källor och skapa nya personakter när grenen är identifierad.
            </p>

            <div className="dk-table-wrap">
              <table className="dk-table">
                <thead>
                  <tr>
                    <th>Kluster</th>
                    <th>Status</th>
                    <th>Kopplad personakt</th>
                    <th>Föreslagen gren</th>
                    <th>Konfidens</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {clusters.map((c) => (
                    <tr key={c.id} className={c.isKnown ? "is-known" : ""}>
                      <td>Kluster {c.id}</td>
                      <td className={c.isKnown ? "dk-muted" : ""}>{c.kopplingStatus}</td>
                      <td className={c.koppladPersonakt.startsWith("—") ? "dk-muted" : ""}>
                        {c.koppladPersonakt}
                      </td>
                      <td className={c.foreslagenGren.trim() ? "" : "dk-muted"}>
                        {c.foreslagenGren.trim() ? c.foreslagenGren : "—"}
                      </td>
                      <td className={c.isKnown ? "dk-muted" : ""}>{c.konfidens}</td>
                      <td className="dk-right">
                        {c.isKnown ? (
                          <Link href="/persons" className="dk-btn-ghost" style={{ textDecoration: "none" }}>
                            Visa
                          </Link>
                        ) : (
                          <button
                            type="button"
                            className="dk-btn-ghost"
                            onClick={() => {
                              setActiveTab(c.id);
                              updateCluster(c.id, {
                                koppladPersonakt:
                                  c.koppladPersonakt === "— ej kopplad"
                                    ? c.foreslagenGren.trim() || `Kluster ${c.id} (utredning)`
                                    : "— ej kopplad",
                              });
                            }}
                          >
                            {c.koppladPersonakt === "— ej kopplad" ? "Koppla" : "Lossa"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="dk-form-actions">
              <span className="dk-left">{statusNote}</span>
              <button type="button" className="dk-btn" onClick={handleCancel}>
                Avbryt
              </button>
              <button type="button" className="dk-btn" onClick={() => handleSave(true)}>
                Spara utkast
              </button>
              <button type="button" className="dk-btn dk-btn-primary" onClick={() => handleSave(false)}>
                Spara klassificering
              </button>
            </div>
          </section>
        </main>

        {/* SIDOPANEL */}
        <aside className="dk-col-side">
          <div className="dk-panel">
            <h3 className="dk-panel-title">Testperson</h3>
            <dl className="dk-kv">
              <dt>Namn</dt>
              <dd>{project?.test_person_short ?? "—"}</dd>
              <dt>Kit</dt>
              <dd className="dk-mono">{kit || "—"}</dd>
              <dt>Företag</dt>
              <dd>{project?.source_platform ?? "—"}</dd>
              <dt>Körning</dt>
              <dd className="dk-mono">{project?.run_date ?? "—"}</dd>
              <dt>Matchningar</dt>
              <dd className="dk-mono">{project?.matches_total ?? 0}</dd>
            </dl>
          </div>

          <div className="dk-panel">
            <h3 className="dk-panel-title">Sammanfattning</h3>
            <dl className="dk-kv">
              <dt>Kluster totalt</dt>
              <dd className="dk-mono">{clusters.length}</dd>
              <dt>Kända</dt>
              <dd className="dk-mono">{clusters.length - unknownClusters.length}</dd>
              <dt>Okända</dt>
              <dd className="dk-mono">{unknownClusters.length}</dd>
              <dt>Matchningar i okända</dt>
              <dd className="dk-mono">{matchesInUnknown}</dd>
              <dt>Namngivna kluster</dt>
              <dd className="dk-mono">{namedCount} / {unknownClusters.length}</dd>
            </dl>
          </div>

          <div className="dk-panel">
            <h3 className="dk-panel-title">Signaler</h3>
            {signals.length === 0 && <div className="dk-muted">Inga signaler.</div>}
            {signals.map((s) => (
              <div key={s.key} className="dk-alert">
                <span className={`dk-dot ${s.ok ? "dk-dot--ok" : ""}`} />
                <div>
                  {s.text}
                  <br />
                  <button type="button" className="dk-link-btn" onClick={() => setActiveTab(s.tab)}>
                    {s.action}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="dk-panel">
            <h3 className="dk-panel-title">Nästa steg</h3>
            <ul className="dk-checklist">
              {checklist.map((item) => (
                <li key={item.id}>
                  <input type="checkbox" checked={item.done} onChange={() => toggleCheck(item.id)} />
                  <span className={item.done ? "is-done" : ""}>{item.label}</span>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </>
  );
}
