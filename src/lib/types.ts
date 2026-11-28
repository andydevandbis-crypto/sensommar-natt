// Radtyper för tabellerna i Supabase (se supabase/schema.sql).
export interface ProjectRow {
  id: string;
  name: string;
  brief: string;
  status: string;
  start_date: string;
  updated_at: string;
  owner: string;
  source_platform: string;
  test_person_name: string;
  test_person_short: string;
  kit: string;
  matches_total: number;
  run_date: string;
  verified_persons: number;
  hypotheses_count: number;
  sources_count: number;
  sources_with_docs: number;
  tree_tracks: number;
  connected_tracks: number;
}

export interface ClusterRow {
  id: string;
  name: string;
  status: string;
  matches_count: number;
}

export interface PersonRow {
  id: string;
  name: string;
  role: string;
  verified: boolean;
  cluster_id: string | null;
  relation_en: string;
  relation_sv: string;
}

export interface TodoRow {
  id: number;
  title: string;
  priority: "high" | "med" | "low";
  category: "dna" | "kallor" | "trad" | "personakter" | "ovrigt";
  due: string;
  done: boolean;
}

export interface ActivityRow {
  id: number;
  logged_at: string;
  message: string;
  kind: string;
}

export interface OverviewData {
  project: ProjectRow | null;
  clusters: ClusterRow[];
  persons: PersonRow[];
  todos: TodoRow[];
  feed: ActivityRow[];
  error: string | null;
}

// Träd
export interface TreeNode {
  id: string;
  type: "person" | "hypothesis" | "note" | "label";
  x: number;
  y: number;
  name?: string;
  years?: string;
  meta?: string;
  known?: boolean;
  text?: string;
}

export interface TreeLink {
  from: string;
  to: string;
  type: "solid" | "dashed";
}

export interface Scenario {
  id: string;
  name: string;
  nodes_json: TreeNode[];
  links_json: TreeLink[];
}

// Karta
export interface PlaceInfo {
  name: string;
  region: string;
  lat: number;
  lon: number;
  labelDx: number;
  labelDy: number;
  anchor?: "start" | "middle" | "end";
}

export interface StepOption {
  text: string;
  place: string;
  kind: string;
}

export interface StoryStep {
  year: number;
  options: StepOption[];
}

export interface MapStoryRow {
  id: string;
  name: string;
  subtitle: string;
  steps_json: StoryStep[];
}

export interface PlaceRow {
  key: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  label_dx: number;
  label_dy: number;
  anchor: "start" | "middle" | "end" | null;
}

// DNA-kluster
export interface MatchRow {
  namn: string;
  delatCm: number;
  maxSegmentCm: number;
  relation: string;
}

export interface SurnameBar {
  namn: string;
  antal: number;
  pct: number;
}

export interface ClusterStateItem {
  id: 1 | 2 | 3 | 4;
  kod: string;
  kortNamn: string;
  statusTag: string;
  isKnown?: boolean;
  matchningar: number;
  cmSpann: string;
  medianCm?: string;
  maxSegment: string;
  barPct: number;
  beskrivning: string;
  foreslagenGren: string;
  konfidens: "Osäker" | "Trolig" | "Säker";
  anteckning: string;
  kopplingStatus: string;
  koppladPersonakt: string;
  topMatches: MatchRow[];
  surnames: SurnameBar[];
}

export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface ClustersData {
  clusters: ClusterStateItem[];
  checklist: ChecklistItem[];
  project: ProjectRow | null;
  error: string | null;
}

// Personakter
export interface LifeEvent {
  id: string;
  typ: string;
  datum: string;
  datumtyp: string;
  ort: string;
  kalla: string;
  konfidens: string;
}

export interface ResidenceItem {
  id: string;
  franAr: string;
  tillAr: string;
  adress: string;
  ort: string;
  lan: string;
  forsamling: string;
  koordinater: string;
  medboende: string[];
  kalla: string;
}

export interface RelationItem {
  id: string;
  roll: string;
  person: string;
  typ: string;
  ar: string;
  kalla: string;
}

export interface SourceRow {
  id: string;
  namn: string;
  typ: string;
  referens: string;
  dokument: string;
  atkomst: string;
  citat: string;
}

export interface LogRow {
  id: string;
  tid: string;
  aktor: string;
  text: string;
  fet?: boolean;
}

export interface AktRecord {
  id: number;
  personId: string;
  fnamn: string;
  mnamn: string;
  enamn: string;
  tnamn: string;
  flicknamn: string;
  altnamn: string;
  kon: string;
  levnadsstatus: string;
  integritet: string;
  visningsnamn: string;
  tillstand: "Aktiv" | "Utkast" | "Under granskning" | "Fastställd";
  ansvarig: string;
  skapad: string;
  andrad: string;
  kitId: string;
  testTyp: string;
  haplogrupp: string;
  totalCm: string;
  delatCm: number;
  segment: number;
  langstaSegmentCm: number;
  icw: number;
  uppskattadRelation: string;
  tradNamn: string;
  antalPersonerITradet: number;
  klusterChips: string[];
  dnaAnteckning: string;
  forskningsanteckningar: string;
  handelser: LifeEvent[];
  bostader: ResidenceItem[];
  relationer: RelationItem[];
  kallor: SourceRow[];
  logg: LogRow[];
}
