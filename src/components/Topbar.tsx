"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SealBadge } from "./SealBadge";
import { ThemeToggle } from "./ThemeToggle";
import { useProjectName } from "@/lib/ProjectContext";

const NAV_ITEMS = [
  { href: "/", label: "Översikt" },
  { href: "/persons", label: "Personakter" },
  { href: "/clusters", label: "DNA-kluster" },
  { href: "/tree", label: "Träd" },
  { href: "/map", label: "Karta" },
  { href: "/dna-painter", label: "DNA Painter" },
  { href: "/sources", label: "Källor" },
];

export function Topbar({
  primaryActionLabel,
  onPrimaryAction,
}: {
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
}) {
  const pathname = usePathname();
  const projectName = useProjectName();

  return (
    <header className="topbar">
      <Link href="/" className="brand">
        <SealBadge size={28} />
        <span>{projectName || "—"}</span>
      </Link>

      <nav className="nav" aria-label="Huvudnavigation">
        {NAV_ITEMS.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <Link key={item.href} href={item.href} className={active ? "is-active" : ""}>
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="topbar-actions">
        {primaryActionLabel && onPrimaryAction && (
          <button type="button" className="ov-btn ov-btn-primary" onClick={onPrimaryAction}>
            {primaryActionLabel}
          </button>
        )}
        <ThemeToggle />
      </div>
    </header>
  );
}