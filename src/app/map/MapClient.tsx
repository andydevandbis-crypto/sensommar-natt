"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Topbar } from "@/components/Topbar";
import type { MapStoryRow, PlaceInfo } from "@/lib/types";

interface HistoryEntry {
  year: number;
  text: string;
  place: string;
  kind: string;
}

function toSVG(p: PlaceInfo) {
  return {
    x: ((p.lon - 10) / 15) * 300,
    y: ((70 - p.lat) / 15) * 700,
  };
}

export default function MapClient({
  initialStories,
  places,
  projectName,
  initialError,
}: {
  initialStories: MapStoryRow[];
  places: Record<string, PlaceInfo>;
  projectName: string;
  initialError: string | null;
}) {
  const [stories, setStories] = useState<MapStoryRow[]>(initialStories);
  const [storyId, setStoryId] = useState<string>(initialStories[0]?.id ?? "");
  const [stepIdx, setStepIdx] = useState<number>(0);
  const [currentPlace, setCurrentPlace] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [visited, setVisited] = useState<Set<string>>(() => new Set());
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1500);
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [errorMsg] = useState<string | null>(initialError);

  const playContainerRef = useRef<HTMLDivElement | null>(null);

  const activeStory = useMemo(
    () => stories.find((s) => s.id === storyId) ?? stories[0],
    [stories, storyId]
  );
  const step = activeStory?.steps_json?.[stepIdx];

  const advance = useCallback(
    (optionIndex: number) => {
      if (!step) return;
      const opt = step.options[optionIndex];
      if (!opt) return;
      setHistory((prev) => [...prev, { year: step.year, text: opt.text, place: opt.place, kind: opt.kind }]);
      setCurrentPlace(opt.place);
      setVisited((prev) => {
        const next = new Set(prev);
        next.add(opt.place);
        return next;
      });
      setStepIdx((prev) => prev + 1);
    },
    [step]
  );

  const stepForward = useCallback(() => {
    if (!step || step.options.length === 0) return;
    const idx = step.options.length === 1 ? 0 : Math.floor(Math.random() * step.options.length);
    advance(idx);
  }, [step, advance]);

  const restart = useCallback(() => {
    setIsPlaying(false);
    setStepIdx(0);
    setCurrentPlace(null);
    setHistory([]);
    setVisited(new Set());
  }, []);

  const shuffle = useCallback(() => {
    if (!activeStory) return;
    setIsPlaying(false);
    const nextHistory: HistoryEntry[] = [];
    const nextVisited = new Set<string>();
    let lastPlace: string | null = null;

    activeStory.steps_json.forEach((st) => {
      if (!st.options.length) return;
      const idx = st.options.length === 1 ? 0 : Math.floor(Math.random() * st.options.length);
      const opt = st.options[idx];
      nextHistory.push({ year: st.year, text: opt.text, place: opt.place, kind: opt.kind });
      nextVisited.add(opt.place);
      lastPlace = opt.place;
    });

    setHistory(nextHistory);
    setVisited(nextVisited);
    setCurrentPlace(lastPlace);
    setStepIdx(activeStory.steps_json.length);
  }, [activeStory]);

  const toggleFullscreen = useCallback(() => {
    const el = playContainerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!step && isPlaying) setIsPlaying(false);
  }, [step, isPlaying]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => stepForward(), speed);
    return () => clearInterval(timer);
  }, [isPlaying, speed, stepForward]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const trailPoints = useMemo(() => {
    return history
      .map((h) => {
        const p = places[h.place];
        if (!p) return null;
        const pos = toSVG(p);
        return `${pos.x},${pos.y}`;
      })
      .filter(Boolean) as string[];
  }, [history, places]);

  const trailD = trailPoints.length >= 2 ? `M ${trailPoints.join(" L ")}` : "";
  const activePlaceObj = currentPlace ? places[currentPlace] : null;
  const activePos = activePlaceObj ? toSVG(activePlaceObj) : null;

  return (
    <>
      <Topbar />

      <div className="mp-subbar">
        <div className="mp-crumb">
          Karta<span className="mp-sep">/</span><b>{projectName || "—"}</b><span className="mp-sep">/</span><span>{activeStory?.name ?? "—"}</span>
        </div>
        <span className="mp-pill mp-pill--live">Kartspår</span>
        <span className="mp-spacer" />
      </div>

      {errorMsg && (
        <div style={{ padding: "10px 24px", background: "#fff5f5", color: "#a4262c", borderBottom: "1px solid #e3e3e3", fontSize: "13px" }}>
          {errorMsg}
        </div>
      )}

      <div ref={playContainerRef} className="mp-play-container">
        <div className="mp-toolbar">
          <div className="mp-tb-group">
            <select
              className="mp-tb-select"
              value={activeStory?.id ?? ""}
              aria-label="Välj spår"
              onChange={(e) => {
                setStoryId(e.target.value);
                restart();
              }}
            >
              {stories.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
            <button className="mp-tb-btn" type="button" onClick={restart}>
              Börja om
            </button>
            <button className="mp-tb-btn" type="button" onClick={shuffle}>
              Slumpa
            </button>
          </div>

          <div className="mp-tb-sep" />

          <div className="mp-tb-group">
            <button
              className={`mp-tb-btn ${!isPlaying ? "mp-tb-primary" : ""}`}
              type="button"
              disabled={!step}
              onClick={() => setIsPlaying((p) => !p)}
            >
              <span>{isPlaying ? "Paus" : "Spela"}</span>
            </button>
            <button className="mp-tb-btn" type="button" disabled={!step} onClick={stepForward}>
              Steg
            </button>
            <select
              className="mp-tb-select"
              value={speed}
              aria-label="Hastighet"
              onChange={(e) => setSpeed(Number(e.target.value))}
            >
              <option value={3000}>Långsam (3s)</option>
              <option value={1500}>Normal (1.5s)</option>
              <option value={800}>Snabb (0.8s)</option>
            </select>
          </div>

          <div className="mp-tb-current">
            <span className="mp-tb-current-year">
              {history.length ? history[history.length - 1].year : "—"}
            </span>
            <span className="mp-tb-current-loc">
              {activePlaceObj ? `${activePlaceObj.name} · ${activePlaceObj.region}` : "Ej påbörjad"}
            </span>
          </div>

          <div className="mp-tb-sep" />

          <div className="mp-tb-group">
            <button className="mp-tb-btn" type="button" onClick={toggleFullscreen}>
              <span>{isFullscreen ? "Stäng" : "Helskärm"}</span>
            </button>
          </div>
        </div>

        <div className="mp-main">
          <div className="mp-map-wrap">
            <svg className="mp-map-svg" viewBox="0 0 300 700" preserveAspectRatio="xMidYMid meet">
              <g>
                <path
                  className="mp-country"
                  d="
                    M 58 686
                    L 50 681
                    L 58 653
                    L 38 593
                    L 24 518
                    L 38 513
                    L 50 462
                    L 44 420
                    L 58 350
                    L 50 280
                    L 90 178
                    L 128 70
                    L 162 47
                    L 210 70
                    L 270 117
                    L 282 196
                    L 230 257
                    L 150 350
                    L 144 434
                    L 170 495
                    L 130 546
                    L 130 583
                    L 90 644
                    Z"
                />
              </g>

              <g>
                {Object.entries(places).map(([key, p]) => {
                  const pos = toSVG(p);
                  const isVisited = visited.has(key);
                  return (
                    <g key={key}>
                      <circle cx={pos.x} cy={pos.y} r={2.2} className={`mp-city-dot ${isVisited ? "is-visited" : ""}`} />
                      <text
                        x={pos.x + (p.labelDx || 6)}
                        y={pos.y + (p.labelDy || -3)}
                        textAnchor={p.anchor || "start"}
                        className={`mp-city-label ${isVisited ? "is-visited" : ""}`}
                      >
                        {p.name}
                      </text>
                    </g>
                  );
                })}
              </g>

              <path className="mp-trail" d={trailD} />

              {activePos && activePlaceObj && (
                <g className="mp-marker-group" transform={`translate(${activePos.x},${activePos.y})`}>
                  <circle className="mp-marker-pulse" cx={0} cy={0} r={7} />
                  <circle className="mp-marker-core" cx={0} cy={0} r={5} />
                  <text
                    className="mp-marker-label"
                    x={activePlaceObj.name.length > 10 ? -6 : 9}
                    y={3}
                    textAnchor={activePlaceObj.name.length > 10 ? "end" : "start"}
                  >
                    {activePlaceObj.name}
                  </text>
                </g>
              )}
            </svg>
          </div>

          <button className="mp-history-toggle" type="button" onClick={() => setHistoryOpen((o) => !o)}>
            <span>{historyOpen ? "Dölj resa" : "Visa resa"}</span>
          </button>

          <aside className="mp-history-panel" hidden={!historyOpen}>
            <div className="mp-history-head">
              <h3 className="mp-history-title">Resa</h3>
              <button className="mp-history-close" type="button" aria-label="Stäng" onClick={() => setHistoryOpen(false)}>
                ×
              </button>
            </div>
            <ol className="mp-history-list">
              {history.length === 0 ? (
                <li className="mp-history-empty">Ingen resa ännu. Klicka på ett händelsekort nedan för att börja.</li>
              ) : (
                history.map((h, i) => (
                  <li key={i} className={`mp-history-item ${i === history.length - 1 ? "is-current" : ""}`}>
                    <span className="mp-history-item-year">{h.year}</span>
                    <span>
                      <span className="mp-history-item-body">{h.text}</span>
                      <span className="mp-history-item-place">{places[h.place]?.name ?? h.place}</span>
                    </span>
                  </li>
                ))
              )}
            </ol>
          </aside>
        </div>

        <div className="mp-dock">
          <div className="mp-dock-head">
            <span className="mp-dock-label">Nästa händelse</span>
            <span className="mp-dock-year">{step ? step.year : "—"}</span>
            <span className="mp-dock-spacer" />
            <span className="mp-dock-hint">
              {!step
                ? "Resan är slut"
                : step.options.length === 1
                ? "En händelse — klicka för att spela upp"
                : "Välj hur resan fortsätter"}
            </span>
          </div>

          <div className="mp-dock-options">
            {!step ? (
              <div className="mp-option-card is-end">
                <div className="mp-end-marker">
                  <div className="mp-end-marker-title">Resan är slut</div>
                  <div className="mp-end-marker-sub">Börja om eller välj ett annat spår</div>
                </div>
              </div>
            ) : (
              step.options.map((opt, idx) => (
                <button
                  key={idx}
                  type="button"
                  className={`mp-option-card ${step.options.length === 1 ? "is-single" : ""}`}
                  onClick={() => advance(idx)}
                >
                  <span className="mp-option-card-year">{step.year}</span>
                  <span className="mp-option-card-text">{opt.text}</span>
                  <span className="mp-option-card-place">
                    {places[opt.place]?.name ?? opt.place}
                    {places[opt.place]?.region ? ` · ${places[opt.place].region}` : ""}
                  </span>
                  <span className="mp-option-card-kind">{opt.kind}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </>
  );
}
