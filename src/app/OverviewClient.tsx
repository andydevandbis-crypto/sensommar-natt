"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Topbar } from "@/components/Topbar";
import { getSupabase, supabaseConfigError } from "@/lib/supabaseClient";
import type { ActivityRow, ClusterRow, OverviewData, PersonRow, ProjectRow, TodoRow } from "@/lib/types";

type FilterMode = "all" | "open" | "high" | "done";

const MISSION_TEXT =
  "Uppdrag: Hitta Yvonne Margareta Vibergs fader. Metod: Kartlägg kluster 2 för att se vart grenarna binder ihop släkten. På så sätt så kan vi förhoppningsvis utröna om det finns nära släkt som har kännedom om misstänkt fader.";

const DEFAULT_ACTIVITY_LIMIT = 5;

export default function OverviewClient({ initial }: { initial: OverviewData }) {
  const [project, setProject] = useState<ProjectRow | null>(initial.project);
  const [clusters, setClusters] = useState<ClusterRow[]>(initial.clusters);
  const [persons, setPersons] = useState<PersonRow[]>(initial.persons);
  const [todos, setTodos] = useState<TodoRow[]>(initial.todos);
  const [feed, setFeed] = useState<ActivityRow[]>(initial.feed);
  const [filter, setFilter] = useState<FilterMode>("all");
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<"high" | "med" | "low">("med");
  const [category, setCategory] = useState<"dna" | "kallor" | "trad" | "personakter" | "ovrigt">("dna");
  const [due, setDue] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(initial.error);
  const [showAllActivities, setShowAllActivities] = useState(false);

  const activities = useMemo(() => feed.filter((x) => x.kind === "activity"), [feed]);
  const alerts = useMemo(() => feed.filter((x) => x.kind === "alert" || x.kind === "alert_ok"), [feed]);

  const visibleActivities = useMemo(() => {
    if (showAllActivities) return activities;
    return activities.slice(0, DEFAULT_ACTIVITY_LIMIT);
  }, [activities, showAllActivities]);

  const counts = useMemo(() => {
    const all = todos.length;
    const done = todos.filter((t) => t.done).length;
    const open = all - done;
    const high = todos.filter((t) => t.priority === "high" && !t.done).length;
    const knownClusters = clusters.filter((c) => c.status.toLowerCase().includes("känd")).length;
    const openClusters = Math.max(0, clusters.length - knownClusters);
    return { all, done, open, high, knownClusters, openClusters };
  }, [todos, clusters]);

  const visibleTodos = useMemo(() => {
    if (filter === "open") return todos.filter((t) => !t.done);
    if (filter === "done") return todos.filter((t) => t.done);
    if (filter === "high") return todos.filter((t) => t.priority === "high" && !t.done);
    return todos;
  }, [todos, filter]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = title.trim();
    if (!clean) return;
    const sb = getSupabase();
    if (!sb) {
      setErrorMsg(supabaseConfigError());
      return;
    }
    const row: TodoRow = { id: Date.now(), title: clean, priority, category, due, done: false };
    const { error } = await sb.from("potatiskord_todos").insert(row);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setTodos((prev) => [row, ...prev]);
    setTitle("");
    setDue("");
  };

  const toggleTodo = async (row: TodoRow) => {
    const sb = getSupabase();
    if (!sb) {
      setErrorMsg(supabaseConfigError());
      return;
    }
    const nextDone = !row.done;
    const { error } = await sb.from("potatiskord_todos").update({ done: nextDone }).eq("id", row.id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setTodos((prev) => prev.map((t) => (t.id === row.id ? { ...t, done: nextDone } : t)));
  };

  const deleteTodo = async (id: number) => {
    const sb = getSupabase();
    if (!sb) {
      setErrorMsg(supabaseConfigError());
      return;
    }
    const { error } = await sb.from("potatiskord_todos").delete().eq("id", id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setTodos((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <>
      <Topbar />

      <div className="ov-subbar">
        <div className="ov-crumb">
          Projekt<span className="ov-sep">/</span><b>{project?.name ?? "—"}</b><span className="ov-sep">/</span>Översikt
        </div>
        {project?.status && <span className="ov-pill ov-pill--active">{project.status}</span>}
        {project?.test_person_short && <span className="ov-pill">Testperson: {project.test_person_short}</span>}
        <span className="ov-spacer" />
        <span className="ov-mono ov-muted">
          {project?.kit ? `Kit ${project.kit}` : ""}{project?.updated_at ? ` · uppdaterad ${project.updated_at}` : ""}
        </span>
      </div>

      {errorMsg && (
        <div style={{ padding: "10px 24px", background: "#fff5f5", color: "#a4262c", borderBottom: "1px solid #e3e3e3", fontSize: "13px" }}>
          {errorMsg}
        </div>
      )}

      <div className="ov-layout">
        <main className="ov-main">
          <section className="ov-hero">
            <div className="ov-hero-eyebrow">Uppdrag</div>
            <h1 className="ov-hero-title">{project?.name ?? "—"}</h1>
            <p className="ov-hero-brief">{MISSION_TEXT}</p>
            <div className="ov-hero-meta">
              <div><span>Start</span><b>{project?.start_date ?? "—"}</b></div>
              <div><span>Ansvarig</span><b>{project?.owner ?? "—"}</b></div>
              <div><span>Testperson</span><b>{project?.test_person_short ?? "—"}</b></div>
              <div><span>Källor</span><b>{project?.source_platform ?? "—"}</b></div>
            </div>
          </section>

          <div className="ov-stats">
            <div className="ov-stat">
              <div className="ov-stat-label">Personakter</div>
              <div className="ov-stat-value">{persons.length}</div>
              <div className="ov-stat-sub">{project?.verified_persons ?? 0} verifierad</div>
            </div>
            <div className="ov-stat">
              <div className="ov-stat-label">Källor</div>
              <div className="ov-stat-value">{project?.sources_count ?? 0}</div>
              <div className="ov-stat-sub">{project?.sources_with_docs ?? 0} med dokument</div>
            </div>
            <div className="ov-stat">
              <div className="ov-stat-label">DNA-kluster</div>
              <div className="ov-stat-value">{clusters.length}</div>
              <div className="ov-stat-sub">{counts.knownClusters} känd · {counts.openClusters} öppna</div>
            </div>
            <div className="ov-stat">
              <div className="ov-stat-label">Trädspår</div>
              <div className="ov-stat-value">{project?.tree_tracks ?? 0}</div>
              <div className="ov-stat-sub">{project?.connected_tracks ?? 0} sammankopplade</div>
            </div>
            <div className="ov-stat">
              <div className="ov-stat-label">Öppna uppdrag</div>
              <div className="ov-stat-value">{counts.open}</div>
              <div className="ov-stat-sub">{counts.high} hög prio</div>
            </div>
            <div className="ov-stat">
              <div className="ov-stat-label">Hypoteser</div>
              <div className="ov-stat-value">{project?.hypotheses_count ?? 0}</div>
              <div className="ov-stat-sub">Under utredning</div>
            </div>
          </div>

          <section className="ov-section">
            <div className="ov-section-head">
              <div className="ov-section-num">01</div>
              <h2 className="ov-section-title">Uppdragslista</h2>
            </div>

            <div className="ov-todo-controls">
              <button type="button" className={`ov-filter-btn ${filter === "all" ? "is-active" : ""}`} onClick={() => setFilter("all")}>
                Alla <span className="ov-filter-count">{counts.all}</span>
              </button>
              <button type="button" className={`ov-filter-btn ${filter === "open" ? "is-active" : ""}`} onClick={() => setFilter("open")}>
                Öppna <span className="ov-filter-count">{counts.open}</span>
              </button>
              <button type="button" className={`ov-filter-btn ${filter === "high" ? "is-active" : ""}`} onClick={() => setFilter("high")}>
                Hög prio <span className="ov-filter-count">{counts.high}</span>
              </button>
              <button type="button" className={`ov-filter-btn ${filter === "done" ? "is-active" : ""}`} onClick={() => setFilter("done")}>
                Klara <span className="ov-filter-count">{counts.done}</span>
              </button>
            </div>

            <form className="ov-todo-add" onSubmit={handleAdd}>
              <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nytt uppdrag…" required />
              <select value={priority} onChange={(e) => setPriority(e.target.value as "high" | "med" | "low")}>
                <option value="high">Hög</option>
                <option value="med">Medel</option>
                <option value="low">Låg</option>
              </select>
              <select value={category} onChange={(e) => setCategory(e.target.value as "dna" | "kallor" | "trad" | "personakter" | "ovrigt")}>
                <option value="dna">DNA</option>
                <option value="kallor">Källor</option>
                <option value="trad">Träd</option>
                <option value="personakter">Personakter</option>
                <option value="ovrigt">Övrigt</option>
              </select>
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
              <button type="submit">+ Lägg till</button>
            </form>

            {visibleTodos.length === 0 ? (
              <div className="ov-todo-empty">Inga uppdrag.</div>
            ) : (
              <ul className="ov-todo-list">
                {visibleTodos.map((t) => (
                  <li key={t.id} className={`ov-todo-item ${t.done ? "is-done" : ""}`}>
                    <button type="button" className="ov-todo-check" onClick={() => toggleTodo(t)} />
                    <div className="ov-todo-title">{t.title}</div>
                    <div className={`ov-todo-priority p-${t.priority}`}>{t.priority}</div>
                    <div className="ov-todo-cat">{t.category}</div>
                    <div className="ov-todo-due">{t.due || "—"}</div>
                    <button type="button" className="ov-todo-delete" onClick={() => deleteTodo(t.id)}>×</button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {activities.length > 0 && (
            <section className="ov-section">
              <div className="ov-section-head">
                <div className="ov-section-num">02</div>
                <h2 className="ov-section-title">Senaste aktivitet</h2>
              </div>

              <details className="ov-activity-dropdown" open>
                <summary className="ov-activity-summary" style={{ cursor: "pointer", listStyle: "none", display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px" }}>
                  <span>Visa / dölj senaste aktivitet ({activities.length})</span>
                </summary>

                <ul className="ov-activity">
                  {visibleActivities.map((a) => (
                    <li key={a.id}>
                      <time>{a.logged_at}</time>
                      <span>{a.message}</span>
                    </li>
                  ))}
                </ul>

                {activities.length > DEFAULT_ACTIVITY_LIMIT && (
                  <div style={{ marginTop: "10px" }}>
                    <button
                      type="button"
                      className="ov-filter-btn"
                      onClick={() => setShowAllActivities((prev) => !prev)}
                    >
                      {showAllActivities ? `Visa färre (${DEFAULT_ACTIVITY_LIMIT})` : `Visa alla (${activities.length})`}
                    </button>
                  </div>
                )}
              </details>
            </section>
          )}
        </main>

        <aside className="ov-col-side">
          {project && (
            <div className="ov-panel">
              <h3 className="ov-panel-title">Testperson</h3>
              <dl className="ov-kv">
                <dt>Namn</dt><dd>{project.test_person_short}</dd>
                <dt>Kit</dt><dd className="ov-mono">{project.kit}</dd>
                <dt>Företag</dt><dd>{project.source_platform}</dd>
                <dt>Matchningar</dt><dd className="ov-mono">{project.matches_total}</dd>
                <dt>Körning</dt><dd className="ov-mono">{project.run_date}</dd>
              </dl>
            </div>
          )}

          {alerts.length > 0 && (
            <div className="ov-panel">
              <h3 className="ov-panel-title">Signaler</h3>
              {alerts.map((al) => (
                <div key={al.id} className="ov-alert">
                  <span className={`ov-dot ${al.kind === "alert_ok" ? "ov-dot--ok" : ""}`} />
                  <div><b>{al.logged_at}</b> {al.message}</div>
                </div>
              ))}
            </div>
          )}

          <div className="ov-panel">
            <h3 className="ov-panel-title">Kluster</h3>
            <ul className="ov-quick-links">
              {clusters.map((c) => (
                <li key={c.id}>
                  <Link href="/clusters">
                    <span>{c.name}</span>
                    <span className="ov-ql-count">{c.status} · {c.matches_count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </>
  );
}