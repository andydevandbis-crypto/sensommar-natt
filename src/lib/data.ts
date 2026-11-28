import "server-only";
import { getAuthenticatedServer } from "./supabaseServer";
import type {
  AktRecord, ActivityRow, ChecklistItem, ClusterRow, ClusterStateItem, ClustersData, MapStoryRow, OverviewData, PersonRow, PlaceInfo, PlaceRow, ProjectRow, Scenario, TodoRow,
} from "./types";

export const PROJECT_ID = "potatiskord";

const EMPTY_OVERVIEW = (error: string | null): OverviewData => ({
  project: null, clusters: [], persons: [], todos: [], feed: [], error,
});

export async function loadOverview(): Promise<OverviewData> {
  const { sb, user, error } = await getAuthenticatedServer();
  if (!user || !sb) return EMPTY_OVERVIEW(error ?? "Ej inloggad.");

  const [proj, cl, pe, td, ac] = await Promise.all([
    sb.from("potatiskord_project").select("*").eq("id", PROJECT_ID).maybeSingle(),
    sb.from("potatiskord_clusters").select("id, name, status, matches_count").order("id"),
    sb.from("potatiskord_persons").select("id, name, role, verified, cluster_id, relation_en, relation_sv").order("id"),
    sb.from("potatiskord_todos").select("id, title, priority, category, due, done").order("id", { ascending: false }),
    sb.from("potatiskord_activity").select("id, logged_at, message, kind").order("id", { ascending: true }),
  ]);
  const err = proj.error || cl.error || pe.error || td.error || ac.error;
  if (err) return EMPTY_OVERVIEW(err.message);

  return {
    project: (proj.data as ProjectRow) ?? null,
    clusters: (cl.data as ClusterRow[]) ?? [],
    persons: (pe.data as PersonRow[]) ?? [],
    todos: (td.data as TodoRow[]) ?? [],
    feed: (ac.data as ActivityRow[]) ?? [],
    error: null,
  };
}

async function loadProjectName(sb: NonNullable<Awaited<ReturnType<typeof getAuthenticatedServer>>["sb"]>): Promise<string> {
  const { data } = await sb.from("potatiskord_project").select("name").eq("id", PROJECT_ID).maybeSingle();
  return (data as { name?: string } | null)?.name ?? "";
}

export interface TreeData { scenarios: Scenario[]; projectName: string; error: string | null }

export async function loadTree(): Promise<TreeData> {
  const { sb, user, error } = await getAuthenticatedServer();
  if (!user || !sb) return { scenarios: [], projectName: "", error: error ?? "Ej inloggad." };
  const [sc, projectName] = await Promise.all([
    sb.from("potatiskord_scenarios").select("id, name, nodes_json, links_json").order("id"),
    loadProjectName(sb),
  ]);
  if (sc.error) return { scenarios: [], projectName, error: sc.error.message };
  return { scenarios: (sc.data as Scenario[]) ?? [], projectName, error: null };
}

export interface MapData { stories: MapStoryRow[]; places: Record<string, PlaceInfo>; projectName: string; error: string | null }

export async function loadMap(): Promise<MapData> {
  const { sb, user, error } = await getAuthenticatedServer();
  if (!user || !sb) return { stories: [], places: {}, projectName: "", error: error ?? "Ej inloggad." };
  const [st, pl, projectName] = await Promise.all([
    sb.from("potatiskord_map_stories").select("id, name, subtitle, steps_json").order("id"),
    sb.from("potatiskord_places").select("key, name, region, lat, lon, label_dx, label_dy, anchor"),
    loadProjectName(sb),
  ]);
  const err = st.error || pl.error;
  if (err) return { stories: [], places: {}, projectName, error: err.message };
  const places: Record<string, PlaceInfo> = {};
  for (const p of (pl.data as PlaceRow[]) ?? []) {
    places[p.key] = { name: p.name, region: p.region, lat: p.lat, lon: p.lon, labelDx: p.label_dx, labelDy: p.label_dy, ...(p.anchor ? { anchor: p.anchor } : {}) };
  }
  return { stories: (st.data as MapStoryRow[]) ?? [], places, projectName, error: null };
}

export async function loadClusters(): Promise<ClustersData> {
  const { sb, user, error } = await getAuthenticatedServer();
  if (!user || !sb) return { clusters: [], checklist: [], project: null, error: error ?? "Ej inloggad." };
  const [st, proj] = await Promise.all([
    sb.from("potatiskord_cluster_state").select("clusters, checklist").eq("id", "default").maybeSingle(),
    sb.from("potatiskord_project").select("*").eq("id", PROJECT_ID).maybeSingle(),
  ]);
  const err = st.error || proj.error;
  if (err) return { clusters: [], checklist: [], project: null, error: err.message };
  const row = st.data as { clusters: ClusterStateItem[]; checklist: ChecklistItem[] } | null;
  return {
    clusters: row?.clusters ?? [],
    checklist: row?.checklist ?? [],
    project: (proj.data as ProjectRow) ?? null,
    error: null,
  };
}

export async function loadPersonakter(): Promise<{ records: AktRecord[]; error: string | null }> {
  const { sb, user, error } = await getAuthenticatedServer();
  if (!user || !sb) return { records: [], error: error ?? "Ej inloggad." };
  const { data, error: err } = await sb.from("potatiskord_personakter").select("data").order("id");
  if (err) return { records: [], error: err.message };
  return { records: (data ?? []).map((r) => r.data as AktRecord), error: null };
}

/** Projektnamn till layout/topbar. Tomt om användaren inte är inloggad eller databasen inte nås. */
export async function getProjectName(): Promise<string> {
  const { sb, user } = await getAuthenticatedServer();
  if (!user || !sb) return "";
  return loadProjectName(sb);
}
