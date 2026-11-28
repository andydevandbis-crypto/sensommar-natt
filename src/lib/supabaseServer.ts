import "server-only";
import { cookies } from "next/headers";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { readSupabaseEnv } from "./supabaseEnv";
import { COOKIE_NAME } from "@/lib/authCookie";

export interface ServerAuthResult {
  sb: SupabaseClient | null;
  user: User | null;
  error: string | null;
}

/** Returnerar Supabase-klient och verifierad användare om giltig cookie finns; annars user = null. */
export async function getAuthenticatedServer(): Promise<ServerAuthResult> {
  const { env, error } = readSupabaseEnv();
  if (!env) return { sb: null, user: null, error };

  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) {
    return { sb: null, user: null, error: "Ej inloggad." };
  }

  const sb = createClient(env.url, env.key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data, error: userErr } = await sb.auth.getUser(token);
  if (userErr || !data.user) {
    return { sb: null, user: null, error: "Ogiltig eller utgången session." };
  }

  return { sb, user: data.user, error: null };
}

/** Behållen hjälpfunktion som kräver autentiserad session innan datafrågor körs. */
export function getSupabaseServer(): { sb: SupabaseClient | null; error: string | null } {
  const { env, error } = readSupabaseEnv();
  if (!env) return { sb: null, error };
  return {
    sb: createClient(env.url, env.key, { auth: { persistSession: false, autoRefreshToken: false } }),
    error: null,
  };
}
