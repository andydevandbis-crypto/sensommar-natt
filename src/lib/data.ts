import "server-only";
import { unstable_cache } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { getAuthenticatedServer } from "./supabaseServer";
import { readSupabaseEnv } from "./supabaseEnv";
import type {
  AktRecord,
  ActivityRow,
  ChecklistItem,
  ClusterRow,
  ClusterStateItem,
  ClustersData,
  MapStoryRow,
  OverviewData,
  PersonRow,
  PlaceInfo,
  PlaceRow,
  ProjectRow,
  Scenario,
  TodoRow,
} from "./types";

export const PROJECT_ID = "potatiskord";
const REVALIDATE_SECONDS = 60;

const EMPTY_OVERVIEW = (error: string | null): OverviewData => ({
  project: null,
  clusters: [],
  persons: [],
  todos: [],
  feed: [],
  error,
});

function createTokenClient(token: string) {
  const { env, error } = readSupabaseEnv();
  if (!env) {
    throw new Error(error ?? "Saknar Supabase-konfiguration.");
  }
  return createClient(env.url, env.key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

async function fetchProjectRow(token: string): Promise<ProjectRow | null> {
  const sb = createTokenClient(token);
  const { data, error } = await sb
    .from("potatiskord_project")
    .select("*")
    .eq("id", PROJECT_ID)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return (data as ProjectRow) ?? null;
}

function getCachedProject(token: string, userId: string): Promise<ProjectRow | null> {
  return unstable_cache(
    () => fetchProjectRow(token),
    ["potatiskord-project", userId, PROJECT_ID],
    { revalidate: REVALIDATE_SECONDS, tags: ["potatiskord", "potatiskord-project"] }
  )();
}

export async function loadOverview(): Promise<OverviewData> {
  const { sb, user, error } = await getAuthenticatedServer();
  if (!user || !sb) return EMPTY_OVERVIEW(error ?? "Ej inloggad.");

  const cookieStore = await import("next/headers").then((m) => m.cookies());
  const { COOKIE_NAME } = await import("@/lib/authCookie");
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return EMPTY_OVERVIEW("Ej inloggad.");

  try {
    const data = await unstable_cache(
      async () => {
        const client = createTokenClient(token);
        const [proj, cl, pe, td, ac] = await Promise.all([
          client.from("potatiskord_project").select("*").eq("id", PROJECT_ID).maybeSingle(),
          client.from("potatiskord_clusters").select("id, name, status, matches_count").order("id"),
          client.from("potatiskord_persons").select("id, name, role, verified, cluster_id, relation_en, relation_sv").order("id"),
          client.from("potatiskord_todos").select("id, title, priority, category, due, done").order("id", { ascending: false }),
          client.from("potatiskord_activity").select("id, logged_at, message, kind").order("id", { ascending: true }),
        ]);
        const err = proj.error || cl.error || pe.error || td.error || ac.error;
        if (err) throw new Error(err.message);

        return {
          project: (proj.data as ProjectRow) ?? null,
          clusters: (cl.data as ClusterRow[]) ?? [],
          persons: (pe.data as PersonRow[]) ?? [],
          todos: (td.data as TodoRow[]) ?? [],
          feed: (ac.data as ActivityRow[]) ?? [],
          error: null,
        } satisfies OverviewData;
      },
      ["potatiskord-overview", user.id, PROJECT_ID],
      { revalidate: REVALIDATE_SECONDS, tags: ["potatiskord", "potatiskord-overview"] }
    )();

    return data;
  } catch (e) {
    return EMPTY_OVERVIEW(e instanceof Error ? e.message : "Kunde inte läsa översikt.");
  }
}

export interface TreeData {
  scenarios: Scenario[];
  projectName: string;
  error: string | null;
}

export async function loadTree(): Promise<TreeData> {
  const { sb, user, error } = await getAuthenticatedServer();
  if (!user || !sb) return { scenarios: [], projectName: "", error: error ?? "Ej inloggad." };

  const cookieStore = await import("next/headers").then((m) => m.cookies());
  const { COOKIE_NAME } = await import("@/lib/authCookie");
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return { scenarios: [], projectName: "", error: "Ej inloggad." };

  try {
    const [project, scenarios] = await Promise.all([
      getCachedProject(token, user.id),
      unstable_cache(
        async () => {
          const client = createTokenClient(token);
          const { data, error: scErr } = await client
            .from("potatiskord_scenarios")
            .select("id, name, nodes_json, links_json")
            .order("id");
          if (scErr) throw new Error(scErr.message);
          return (data as Scenario[]) ?? [];
        },
        ["potatiskord-tree", user.id],
        { revalidate: REVALIDATE_SECONDS, tags: ["potatiskord", "potatiskord-tree"] }
      )(),
    ]);

    return {
      scenarios,
      projectName: project?.name ?? "",
      error: null,
    };
  } catch (e) {
    return {
      scenarios: [],
      projectName: "",
      error: e instanceof Error ? e.message : "Kunde inte läsa träddata.",
    };
  }
}

export interface MapData {
  stories: MapStoryRow[];
  places: Record<string, PlaceInfo>;
  projectName: string;
  error: string | null;
}

export async function loadMap(): Promise<MapData> {
  const { sb, user, error } = await getAuthenticatedServer();
  if (!user || !sb) return { stories: [], places: {}, projectName: "", error: error ?? "Ej inloggad." };

  const cookieStore = await import("next/headers").then((m) => m.cookies());
  const { COOKIE_NAME } = await import("@/lib/authCookie");
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return { stories: [], places: {}, projectName: "", error: "Ej inloggad." };

  try {
    const [project, mapPayload] = await Promise.all([
      getCachedProject(token, user.id),
      unstable_cache(
        async () => {
          const client = createTokenClient(token);
          const [st, pl] = await Promise.all([
            client.from("potatiskord_map_stories").select("id, name, subtitle, steps_json").order("id"),
            client.from("potatiskord_places").select("key, name, region, lat, lon, label_dx, label_dy, anchor"),
          ]);
          const err = st.error || pl.error;
          if (err) throw new Error(err.message);

          const places: Record<string, PlaceInfo> = {};
          for (const p of (pl.data as PlaceRow[]) ?? []) {
            places[p.key] = {
              name: p.name,
              region: p.region,
              lat: p.lat,
              lon: p.lon,
              labelDx: p.label_dx,
              labelDy: p.label_dy,
              ...(p.anchor ? { anchor: p.anchor } : {}),
            };
          }

          return {
            stories: (st.data as MapStoryRow[]) ?? [],
            places,
          };
        },
        ["potatiskord-map", user.id],
        { revalidate: REVALIDATE_SECONDS, tags: ["potatiskord", "potatiskord-map"] }
      )(),
    ]);

    return {
      stories: mapPayload.stories,
      places: mapPayload.places,
      projectName: project?.name ?? "",
      error: null,
    };
  } catch (e) {
    return {
      stories: [],
      places: {},
      projectName: "",
      error: e instanceof Error ? e.message : "Kunde inte läsa kartdata.",
    };
  }
}

export async function loadClusters(): Promise<ClustersData> {
  const { sb, user, error } = await getAuthenticatedServer();
  if (!user || !sb) return { clusters: [], checklist: [], project: null, error: error ?? "Ej inloggad." };

  const cookieStore = await import("next/headers").then((m) => m.cookies());
  const { COOKIE_NAME } = await import("@/lib/authCookie");
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return { clusters: [], checklist: [], project: null, error: "Ej inloggad." };

  try {
    const [project, stateRow] = await Promise.all([
      getCachedProject(token, user.id),
      unstable_cache(
        async () => {
          const client = createTokenClient(token);
          const { data, error: stErr } = await client
            .from("potatiskord_cluster_state")
            .select("clusters, checklist")
            .eq("id", "default")
            .maybeSingle();
          if (stErr) throw new Error(stErr.message);
          return (data as { clusters: ClusterStateItem[]; checklist: ChecklistItem[] } | null) ?? null;
        },
        ["potatiskord-clusters", user.id],
        { revalidate: REVALIDATE_SECONDS, tags: ["potatiskord", "potatiskord-clusters"] }
      )(),
    ]);

    return {
      clusters: stateRow?.clusters ?? [],
      checklist: stateRow?.checklist ?? [],
      project,
      error: null,
    };
  } catch (e) {
    return {
      clusters: [],
      checklist: [],
      project: null,
      error: e instanceof Error ? e.message : "Kunde inte läsa klusterdata.",
    };
  }
}

export async function loadPersonakter(): Promise<{ records: AktRecord[]; error: string | null }> {
  const { sb, user, error } = await getAuthenticatedServer();
  if (!user || !sb) return { records: [], error: error ?? "Ej inloggad." };

  const cookieStore = await import("next/headers").then((m) => m.cookies());
  const { COOKIE_NAME } = await import("@/lib/authCookie");
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return { records: [], error: "Ej inloggad." };

  try {
    const records = await unstable_cache(
      async () => {
        const client = createTokenClient(token);
        const { data, error: err } = await client
          .from("potatiskord_personakter")
          .select("data")
          .order("id");
        if (err) throw new Error(err.message);
        return (data ?? []).map((r) => r.data as AktRecord);
      },
      ["potatiskord-personakter", user.id],
      { revalidate: REVALIDATE_SECONDS, tags: ["potatiskord", "potatiskord-personakter"] }
    )();

    return { records, error: null };
  } catch (e) {
    return {
      records: [],
      error: e instanceof Error ? e.message : "Kunde inte läsa personakter.",
    };
  }
}

/** Projektnamn till layout/topbar. Tomt om användaren inte är inloggad eller databasen inte nås. */
export async function getProjectName(): Promise<string> {
  const { sb, user } = await getAuthenticatedServer();
  if (!user || !sb) return "";

  const cookieStore = await import("next/headers").then((m) => m.cookies());
  const { COOKIE_NAME } = await import("@/lib/authCookie");
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return "";

  try {
    const project = await getCachedProject(token, user.id);
    return project?.name ?? "";
  } catch {
    return "";
  }
}
