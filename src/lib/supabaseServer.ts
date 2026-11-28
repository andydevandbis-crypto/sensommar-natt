import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSupabaseEnv } from "./supabaseEnv";

/** Serverklient för server components. Ingen session lagras. */
export function getSupabaseServer(): { sb: SupabaseClient | null; error: string | null } {
  const { env, error } = readSupabaseEnv();
  if (!env) return { sb: null, error };
  return {
    sb: createClient(env.url, env.key, { auth: { persistSession: false, autoRefreshToken: false } }),
    error: null,
  };
}
