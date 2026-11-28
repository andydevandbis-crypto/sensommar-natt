// Gemensam läsning och validering av Supabase-miljövariabler (används av klient och server).
export interface SupabaseEnv {
  url: string;
  key: string;
}

export const SUPABASE_MISSING_MSG =
  "Supabase är inte konfigurerat (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY saknas).";

function clean(v: string | undefined): string {
  return (v ?? "").trim().replace(/^["']|["']$/g, "");
}

/** Returnerar { env } eller { error } – kastar aldrig, så en felkonfiguration inte kraschar renderingen. */
export function readSupabaseEnv(): { env: SupabaseEnv; error: null } | { env: null; error: string } {
  const url = clean(process.env.NEXT_PUBLIC_SUPABASE_URL)
    .replace(/\/rest\/v1\/?$/i, "")
    .replace(/\/+$/, "");
  const key = clean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

  if (!url || !key) return { env: null, error: SUPABASE_MISSING_MSG };
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) {
    return { env: null, error: `Ogiltig NEXT_PUBLIC_SUPABASE_URL: "${url}". Ska vara https://<projekt-id>.supabase.co` };
  }
  if (key.startsWith("sb_secret_")) {
    return { env: null, error: "Använd anon/publishable-nyckeln, aldrig en secret-nyckel i appen." };
  }
  return { env: { url, key }, error: null };
}
