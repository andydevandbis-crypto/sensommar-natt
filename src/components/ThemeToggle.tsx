"use client";

import React, { useEffect, useState } from "react";

export function ThemeToggle() {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("sensommarnatt.theme");
      if (saved === "dark" || saved === "light") {
        setTheme(saved);
        document.documentElement.setAttribute("data-theme", saved);
      } else {
        const attr = document.documentElement.getAttribute("data-theme");
        if (attr === "dark") setTheme("dark");
      }
    } catch {
      // ignorerar lagringsfel
    }
  }, []);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("sensommarnatt.theme", next);
    } catch {
      // ignorerar lagringsfel
    }
  }

  return (
    <button
      type="button"
      className="btn"
      onClick={toggleTheme}
      aria-label="Växla mellan ljus och mörk vy"
      title="Växla ljus / mörk vy"
    >
      {theme === "light" ? "Mörk vy" : "Ljus vy"}
    </button>
  );
}
