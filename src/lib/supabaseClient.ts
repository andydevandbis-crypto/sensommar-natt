import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSupabaseEnv } from "./supabaseEnv";

let cachedClient: SupabaseClient | null = null;

/** Webbläsarklient. Returnerar null om konfigurationen saknas eller är ogiltig (se supabaseConfigError). */
export function getSupabase(): SupabaseClient | null {
  const { env } = readSupabaseEnv();
  if (!env) return null;
  if (!cachedClient) cachedClient = createClient(env.url, env.key);
  return cachedClient;
}

export function supabaseConfigError(): string | null {
  return readSupabaseEnv().error;
}
