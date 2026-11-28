"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Topbar } from "@/components/Topbar";
import { Subbar } from "@/components/Subbar";
import { SealBadge } from "@/components/SealBadge";
import { getSupabase, supabaseConfigError } from "@/lib/supabaseClient";
import { useProjectName } from "@/lib/ProjectContext";

export default function LoginPage() {
  const router = useRouter();
  const projectName = useProjectName();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    const supabase = getSupabase();
    if (!supabase) {
      setMessage(supabaseConfigError() ?? "Supabase saknas.");
      setLoading(false);
      return;
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);

    if (error) {
      setMessage(error.message);
      return;
    }

    router.push("/");
  }

  return (
    <>
      <Topbar primaryActionLabel="Översikt" />
      <Subbar trail={["Projekt", projectName || "—", "Logga in"]} pills={[{ label: "Åtkomst", tone: "active" }]} />

      <div style={{ maxWidth: 440, margin: "64px auto", padding: "0 24px" }}>
        <div className="panel" style={{ padding: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
            <SealBadge size={38} />
            <div>
              <div className="section-title" style={{ margin: 0 }}>Logga in</div>
              <div style={{ fontSize: 12, color: "var(--ink-3)" }}>{projectName || "—"} · Släktforskning</div>
            </div>
          </div>

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <label htmlFor="email" style={{ display: "block", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.1em", color: "var(--ink-3)", marginBottom: 6 }}>
                E-postadress
              </label>
              <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="namn@exempel.se" />
            </div>

            <div>
              <label htmlFor="password" style={{ display: "block", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.1em", color: "var(--ink-3)", marginBottom: 6 }}>
                Lösenord
              </label>
              <input id="password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </div>

            {message && (
              <div style={{ fontSize: 12.5, color: "var(--warn)", padding: "8px 10px", border: "1px solid var(--line)" }}>
                {message}
              </div>
            )}

            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? "Loggar in…" : "Logga in"}
            </button>
          </form>
        </div>
      </div>
    </>
  );
}
