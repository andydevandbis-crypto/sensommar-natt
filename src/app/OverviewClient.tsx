"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Topbar } from "@/components/Topbar";
import { getSupabase, supabaseConfigError } from "@/lib/supabaseClient";
import type { ActivityRow, ClusterRow, OverviewData, PersonRow, ProjectRow, TodoRow } from "@/lib/types";

type FilterMode = "all" | "open" | "high" | "done";
type MisstankeGrad = "Kan misstänkas" | "Skäligen misstänkt" | "På sannolika skäl misstänkt";
type AktivtMorfarFalt = "namn" | "beskrivning" | null;

interface MisstanktMorfarPerson {
  id: string;
  grad: MisstankeGrad;
  namn: string;
  beskrivning: string;
}

const MORFAR_GRADER: MisstankeGrad[] = [
  "Kan misstänkas",
  "Skäligen misstänkt",
  "På sannolika skäl misstänkt",
];

const MORFAR_STORAGE_KEY = "potatiskord_misstankt_morfar_lista_v1";

const DEFAULT_MORFARS: MisstanktMorfarPerson[] = [
  {
    id: "morfar-1",
    grad: "Kan misstänkas",
    namn: "Okänt namn",
    beskrivning: "Kort beskrivning...",
  },
];

const MISSION_TEXT =
  "Uppdrag: Hitta Yvonne Margareta Vibergs fader. Metod: Kartlägg kluster 2 för att se vart grenarna binder ihop släkten. På så sätt så kan vi förhoppningsvis utröna om det finns nära släkt som har kännedom om misstänkt fader.";

const MAX_RECENT_ACTIVITIES = 5;

function formatNow(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export default function OverviewClient({ initial }: { initial: OverviewData }) {
  const [project, setProject] = useState<ProjectRow | null>(initial.project);
  const [clusters, setClusters] = useState<ClusterRow[]>(initial.clusters);
  const [persons, setPersons] = useState<PersonRow[]>(initial.persons);
  const [personCount, setPersonCount] = useState<number>(initial.persons.length);
  const [todos, setTodos] = useState<TodoRow[]>(initial.todos);
  const [feed, setFeed] = useState<ActivityRow[]>(initial.feed);
  const [filter, setFilter] = useState<FilterMode>("all");
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<"high" | "med" | "low">("med");
  const [category, setCategory] = useState<"dna" | "kallor" | "trad" | "personakter" | "ovrigt">("dna");
  const [due, setDue] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(initial.error);

  const [morfars, setMorfars] = useState<MisstanktMorfarPerson[]>(DEFAULT_MORFARS);
  const [aktivEdit, setAktivEdit] = useState<{ id: string; falt: AktivtMorfarFalt } | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(MORFAR_STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const cleanList: MisstanktMorfarPerson[] = parsed.map((item, index) => ({
          id: typeof item?.id === "string" && item.id ? item.id : `morfar-${index + 1}`,
          grad: MORFAR_GRADER.includes(item?.grad) ? item.grad : "Kan misstänkas",
          namn: typeof item?.namn === "string" ? item.namn : "Okänt namn",
          beskrivning: typeof item?.beskrivning === "string" ? item.beskrivning : "Kort beskrivning...",
        }));
        setMorfars(cleanList);
      }
    } catch {
      // Ignorera lagringsfel
    }
  }, []);

  const sparaMorfars = (next: MisstanktMorfarPerson[]) => {
    setMorfars(next);
    try {
      window.localStorage.setItem(MORFAR_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignorera lagringsfel
    }
  };

  const laggTillMorfar = () => {
    const nyId = `morfar-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nyPerson: MisstanktMorfarPerson = {
      id: nyId,
      grad: "Kan misstänkas",
      namn: "Ny kandidat",
      beskrivning: "Kort beskrivning...",
    };
    sparaMorfars([...morfars, nyPerson]);
    setAktivEdit({ id: nyId, falt: "namn" });
  };

  const cyklaGrad = (id: string, nuvarande: MisstankeGrad) => {
    const idx = MORFAR_GRADER.indexOf(nuvarande);
    const nasta = MORFAR_GRADER[(idx + 1) % MORFAR_GRADER.length];
    sparaMorfars(morfars.map((m) => (m.id === id ? { ...m, grad: nasta } : m)));
  };

  const uppdateraMorfar = <K extends keyof Omit<MisstanktMorfarPerson, "id">>(
    id: string,
    falt: K,
    varde: MisstanktMorfarPerson[K]
  ) => {
    sparaMorfars(morfars.map((m) => (m.id === id ? { ...m, [falt]: varde } : m)));
  };

  const taBortMorfar = (id: string) => {
    if (morfars.length <= 1) return;
    sparaMorfars(morfars.filter((m) => m.id !== id));
    if (aktivEdit?.id === id) setAktivEdit(null);
  };

  useEffect(() => {
    let active = true;
    const sb = getSupabase();
    if (!sb) return;

    (async () => {
      const { count, error } = await sb
        .from("potatiskord_personakter")
        .select("*", { count: "exact", head: true });

      if (!active) return;
      if (!error && typeof count === "number") {
        setPersonCount(count);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const sb = getSupabase();
    if (!sb) return;

    (async () => {
      const { data, error } = await sb
        .from("potatiskord_activity")
        .select("id, logged_at, message, kind")
        .order("logged_at", { ascending: false });

      if (!active) return;
      if (!error && Array.isArray(data)) {
        setFeed(data as ActivityRow[]);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const logActivity = async (message: string, kind: "activity" | "alert" | "alert_ok" = "activity") => {
    const logged_at = formatNow();
    const tempRow: ActivityRow = {
      id: Date.now(),
      logged_at,
      message,
      kind,
    };

    setFeed((prev) => [tempRow, ...prev]);

    const sb = getSupabase();
    if (!sb) return;

    const { data, error } = await sb
      .from("potatiskord_activity")
      .insert({ logged_at, message, kind })
      .select("id, logged_at, message, kind")
      .single();

    if (!error && data) {
      setFeed((prev) => prev.map((x) => (x.id === tempRow.id ? (data as ActivityRow) : x)));
    }
  };

  const activities = useMemo(
    () =>
      feed
        .filter((x) => x.kind === "activity")
        .sort((a, b) => (b.logged_at || "").localeCompare(a.logged_at || "")),
    [feed]
  );

  const alerts = useMemo(() => feed.filter((x) => x.kind === "alert" || x.kind === "alert_ok"), [feed]);

  const recentActivities = useMemo(
    () => activities.slice(0, MAX_RECENT_ACTIVITIES),
    [activities]
  );

  const counts = useMemo(() => {
    const all = todos.length;
    const done = todos.filter((t) => t.done).length;
    const open = all - done;
    const high = todos.filter((t) => t.priority === "high" && !t.done).length;
    return { all, done, open, high };
  }, [todos]);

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
    await logActivity(`Nytt uppdrag: ${clean}`, "activity");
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
    await logActivity(
      nextDone ? `Klarmarkerade uppdrag: ${row.title}` : `Återöppnade uppdrag: ${row.title}`,
      "activity"
    );
  };

  const deleteTodo = async (id: number) => {
    const sb = getSupabase();
    if (!sb) {
      setErrorMsg(supabaseConfigError());
      return;
    }
    const target = todos.find((t) => t.id === id);
    const { error } = await sb.from("potatiskord_todos").delete().eq("id", id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setTodos((prev) => prev.filter((t) => t.id !== id));
    await logActivity(`Tog bort uppdrag: ${target?.title ?? `id ${id}`}`, "activity");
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
          </section>

          <section className="ov-section">
            <div style={{ marginBottom: "8px" }}>
              <h2
                role="button"
                tabIndex={0}
                onClick={laggTillMorfar}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") laggTillMorfar();
                }}
                className="ov-section-title"
                style={{ margin: 0, cursor: "pointer", display: "inline-block" }}
              >
                Misstänkt morfar
              </h2>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "10px" }}>
              {morfars.map((m) => {
                const arAktivt = (falt: AktivtMorfarFalt) =>
                  aktivEdit?.id === m.id && aktivEdit.falt === falt;

                return (
                  <div
                    key={m.id}
                    className="ov-stat"
                    style={{ display: "flex", flexDirection: "column", gap: "4px", padding: "12px 14px" }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={() => cyklaGrad(m.id, m.grad)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") cyklaGrad(m.id, m.grad);
                        }}
                        className="ov-stat-label"
                        style={{ cursor: "pointer" }}
                      >
                        {m.grad}
                      </span>

                      {morfars.length > 1 && (
                        <button
                          type="button"
                          onClick={() => taBortMorfar(m.id)}
                          style={{ cursor: "pointer", background: "none", border: "none", padding: 0, fontSize: "13px", lineHeight: 1 }}
                        >
                          ×
                        </button>
                      )}
                    </div>

                    <div>
                      {arAktivt("namn") ? (
                        <input
                          type="text"
                          autoFocus
                          value={m.namn}
                          onChange={(e) => uppdateraMorfar(m.id, "namn", e.target.value)}
                          onBlur={() => setAktivEdit(null)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") setAktivEdit(null);
                          }}
                          style={{ padding: "1px 4px", fontSize: "14px", fontWeight: 600, width: "100%" }}
                        />
                      ) : (
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={() => setAktivEdit({ id: m.id, falt: "namn" })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") setAktivEdit({ id: m.id, falt: "namn" });
                          }}
                          style={{ cursor: "pointer", fontSize: "14px", fontWeight: 600, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                        >
                          {m.namn}
                        </span>
                      )}
                    </div>

                    {arAktivt("beskrivning") ? (
                      <input
                        type="text"
                        autoFocus
                        value={m.beskrivning}
                        onChange={(e) => uppdateraMorfar(m.id, "beskrivning", e.target.value)}
                        onBlur={() => setAktivEdit(null)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") setAktivEdit(null);
                        }}
                        style={{ padding: "1px 4px", fontSize: "12px", width: "100%" }}
                      />
                    ) : (
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={() => setAktivEdit({ id: m.id, falt: "beskrivning" })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") setAktivEdit({ id: m.id, falt: "beskrivning" });
                        }}
                        className="ov-stat-sub"
                        style={{ cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                      >
                        {m.beskrivning}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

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

          {recentActivities.length > 0 && (
            <section className="ov-section">
              <div className="ov-section-head">
                <div className="ov-section-num">02</div>
                <h2 className="ov-section-title">Senaste aktivitet</h2>
              </div>

              <details className="ov-activity-dropdown" open>
                <summary className="ov-activity-summary" style={{ cursor: "pointer", listStyle: "none", display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px" }}>
                  <span>Visa / dölj senaste aktivitet ({recentActivities.length})</span>
                </summary>

                <ul className="ov-activity">
                  {recentActivities.map((a) => (
                    <li key={a.id}>
                      <time>{a.logged_at}</time>
                      <span>{a.message}</span>
                    </li>
                  ))}
                </ul>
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