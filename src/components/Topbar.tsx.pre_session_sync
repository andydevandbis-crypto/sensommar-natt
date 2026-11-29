"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { SealBadge } from "./SealBadge";
import { ThemeToggle } from "./ThemeToggle";
import { useProjectName } from "@/lib/ProjectContext";
import { getSupabase } from "@/lib/supabaseClient";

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
  hideNav = false,
}: {
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
  hideNav?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const projectName = useProjectName();
  const [loggingOut, setLoggingOut] = useState(false);

  const isLoginPage = pathname === "/login";
  const showNav = !hideNav && !isLoginPage;
  const brandLabel = projectName || "Sensommarnatt";

  async function handleLogout() {
    setLoggingOut(true);
    try {
      const supabase = getSupabase();
      if (supabase) {
        await supabase.auth.signOut();
      }
      await fetch("/api/auth/session", { method: "DELETE" });
    } finally {
      setLoggingOut(false);
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <header className="topbar">
      <Link href={isLoginPage ? "/login" : "/"} className="brand">
        <SealBadge size={28} />
        <span>{brandLabel}</span>
      </Link>

      {showNav && (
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
      )}

      <div className="topbar-actions">
        {showNav && primaryActionLabel && onPrimaryAction && (
          <button type="button" className="ov-btn ov-btn-primary" onClick={onPrimaryAction}>
            {primaryActionLabel}
          </button>
        )}
        {!isLoginPage && (
          <button type="button" className="ov-btn" onClick={handleLogout} disabled={loggingOut}>
            {loggingOut ? "Loggar ut…" : "Logga ut"}
          </button>
        )}
        <ThemeToggle />
      </div>
    </header>
  );
}
