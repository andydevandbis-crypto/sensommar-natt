"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabase, supabaseConfigError } from "@/lib/supabaseClient";
import { SealBadge } from "@/components/SealBadge";

export default function LoginPage() {
  const router = useRouter();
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

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.session?.access_token) {
      setLoading(false);
      setMessage(error?.message ?? "Kunde inte starta session.");
      return;
    }

    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ access_token: data.session.access_token }),
    });

    setLoading(false);
    if (!res.ok) {
      const errData = (await res.json().catch(() => null)) as { error?: string } | null;
      setMessage(errData?.error ?? "Kunde inte spara serversession.");
      return;
    }

    router.push("/");
    router.refresh();
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <form
        onSubmit={handleSubmit}
        style={{
          width: "100%",
          maxWidth: 320,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 8,
            marginBottom: 4,
            textAlign: "center",
          }}
        >
          <SealBadge size="{56}"/>
          <h1 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
            UPPDRAG: MAJBRIS - SÖKANDET EFTER EN MORFAR
          </h1>
        </div>
        <input
          type="email"
          required
          autoComplete="email"
          className="login-input"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="E-post"
        />
        <input
          type="password"
          required
          autoComplete="current-password"
          className="login-input"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Lösenord"
        />
        {message && <div className="login-error">{message}</div>}
        <button type="submit" className="login-submit" disabled={loading}>
          {loading ? "Loggar in…" : "Logga in"}
        </button>
      </form>
    </main>
  );
}