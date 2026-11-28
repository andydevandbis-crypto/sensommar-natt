import React from "react";

interface SubbarProps {
  trail: string[];
  pills?: { label: string; tone?: "active" | "dna" | "warn" }[];
  rightText?: string;
}

export function Subbar({ trail, pills = [], rightText = "" }: SubbarProps) {
  return (
    <div className="subbar">
      <div className="crumb">
        {trail.map((part, idx) => {
          const isLast = idx === trail.length - 1;
          return (
            <React.Fragment key={`${part}-${idx}`}>
              {idx > 0 && <span className="sep">/</span>}
              {isLast ? <b>{part}</b> : <span>{part}</span>}
            </React.Fragment>
          );
        })}
      </div>

      {pills.map((p) => (
        <span
          key={p.label}
          className={`pill ${p.tone === "active" || p.tone === "dna" ? "pill--active" : p.tone === "warn" ? "pill--warn" : ""}`}
        >
          {p.label}
        </span>
      ))}

      <span className="spacer" />
      <span className="mono" style={{ color: "var(--ink-3)", whiteSpace: "nowrap" }}>
        {rightText}
      </span>
    </div>
  );
}
