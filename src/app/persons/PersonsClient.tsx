"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Topbar } from "@/components/Topbar";
import { getSupabase, supabaseConfigError } from "@/lib/supabaseClient";
import type { AktRecord, SourceRow } from "@/lib/types";

type RelationRole = "Mamma" | "Pappa" | "Dotter" | "Son";

const PRESET_EVENT_TYPES = [
  "Födelse",
  "Vigsel",
  "Skilsmässa",
  "Död",
  "Flytt",
] as const;

const ROLE_OPTIONS: RelationRole[] = ["Mamma", "Pappa", "Dotter", "Son"];

const SOURCE_TYPE_OPTIONS = [
  "Kyrkobok",
  "Folkräkning",
  "Bouppteckning",
  "Mantalslängd",
  "Flytt- & vigselattest",
  "DNA-matchning",
  "Övrigt",
] as const;

const MAX_DROPDOWN_ITEMS = 15;
const UPPDRAG_TEXT = "";
const UPPDRAG_STORAGE_KEY = "potatiskord_uppdragslista";
const MAX_STORED_DOC_BYTES = 1_500_000;

interface TodoItem {
  id: string;
  text: string;
  done: boolean;
}

interface StoredDoc {
  name: string;
  type?: string;
  size?: number;
  dataUrl?: string;
}

type EventItem = AktRecord["handelser"][number] & {
  franDatum?: string;
  tillDatum?: string;
  egenTyp?: string;
  ovrigtInfo?: string;
  kallaVal?: string;
  dokument?: string;
  dokumentFil?: StoredDoc | null;
  personKoppling?: string;
  personKopplingId?: number | null;
};

type ResidenceItem = AktRecord["bostader"][number] & {
  dokument?: string;
  dokumentFil?: StoredDoc | null;
};

type RelationItem = AktRecord["relationer"][number] & {
  dokument?: string;
  dokumentFil?: StoredDoc | null;
};

type ExtendedAktRecord = Omit<AktRecord, "handelser" | "bostader" | "relationer"> & {
  todos?: TodoItem[];
  identitetKalla?: string;
  identitetDokument?: string;
  identitetDokumentFil?: StoredDoc | null;
  handelser: EventItem[];
  bostader: ResidenceItem[];
  relationer: RelationItem[];
};

function nowStamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function todayStr(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function isUnreasonableText(val: string | undefined): boolean {
  if (!val) return false;
  const s = val.trim().toLowerCase();
  if (!s) return false;
  return (
    s === "hedberg" ||
    s.includes("autoclusters") ||
    s.includes("auto cluster") ||
    s.includes("auto-cluster")
  );
}

function cleanFieldText(val: string | undefined): string {
  if (!val) return "";
  return isUnreasonableText(val) ? "" : val;
}

function cleanSnCode(raw: unknown, fallbackId: number): string {
  const safeId =
    Number.isFinite(Number(fallbackId)) && Number(fallbackId) > 0
      ? Math.floor(Number(fallbackId))
      : 1;
  const s = String(raw ?? "").trim();
  if (!s || s.toLowerCase().includes("nan")) {
    return `SN-${String(safeId).padStart(4, "0")}`;
  }
  const m = s.match(/SN-(\d+)/i);
  if (m) {
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n >= 0) {
      return `SN-${String(n).padStart(4, "0")}`;
    }
  }
  return s;
}

function parseSortableDate(val: string | undefined): number {
  if (!val) return Number.MAX_SAFE_INTEGER;
  const cleaned = val.trim();
  if (!cleaned) return Number.MAX_SAFE_INTEGER;
  const isoMatch = cleaned.match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = isoMatch[2] ? parseInt(isoMatch[2], 10) : 1;
    const d = isoMatch[3] ? parseInt(isoMatch[3], 10) : 1;
    if (Number.isFinite(y)) return y * 10000 + m * 100 + d;
  }
  const anyYear = cleaned.match(/(\d{4})/);
  if (anyYear) {
    const y = parseInt(anyYear[1], 10);
    if (Number.isFinite(y)) return y * 10000 + 101;
  }
  return Number.MAX_SAFE_INTEGER;
}

function extractBirthYear(rec: Pick<ExtendedAktRecord, "handelser">): string {
  const birthEv = (rec.handelser ?? []).find((h) => {
    const t = (h.typ ?? "").trim().toLowerCase();
    return t === "födelse" || t === "födelsedatum" || t === "fodd" || t === "född";
  });
  const candidate = birthEv?.franDatum || birthEv?.datum || birthEv?.tillDatum || "";
  const m = candidate.match(/\b(\d{4})\b/);
  return m ? m[1] : "";
}

function buildTreeDisplayName(
  rec: Pick<
    ExtendedAktRecord,
    "fnamn" | "mnamn" | "enamn" | "tnamn" | "personId" | "id" | "handelser"
  >
): string {
  const first = rec.fnamn?.trim() || rec.tnamn?.trim() || "";
  const last = rec.enamn?.trim() || "";
  const baseName =
    [first, last].filter(Boolean).join(" ").trim() ||
    [rec.fnamn?.trim(), rec.mnamn?.trim(), rec.enamn?.trim()]
      .filter(Boolean)
      .join(" ")
      .trim() ||
    `Person (${cleanSnCode(rec.personId, rec.id)})`;
  const birthYear = extractBirthYear(rec);
  return birthYear ? `${baseName} (${birthYear})` : baseName;
}

function normalizeRelationType(rawTyp: string | undefined): string {
  const t = (rawTyp ?? "").trim();
  if (!t || t.toLowerCase() === "styrelation") return "Styv";
  return t;
}

function normalizeRelationRole(rawRole: string | undefined): string {
  const r = (rawRole ?? "").trim();
  if (!r || r.toLowerCase() === "barn") return "Dotter";
  return r;
}

function normalizeEvent(rawEv: EventItem): EventItem {
  const fran = cleanFieldText(rawEv.franDatum ?? rawEv.datum ?? "");
  const till = cleanFieldText(rawEv.tillDatum ?? "");
  const rawTyp = (rawEv.typ ?? "").trim();
  const isPreset = (PRESET_EVENT_TYPES as readonly string[]).includes(rawTyp);
  const selectVal =
    isPreset ? rawTyp : rawTyp === "Övrigt" || rawTyp.length > 0 ? "Övrigt" : "Födelse";
  const egen = selectVal === "Övrigt" ? (rawEv.egenTyp ?? (isPreset ? "" : rawTyp)) : "";

  return {
    ...rawEv,
    typ: selectVal === "Övrigt" ? (egen.trim() ? egen.trim() : "Övrigt") : selectVal,
    egenTyp: egen,
    ovrigtInfo: cleanFieldText(rawEv.ovrigtInfo),
    franDatum: fran,
    tillDatum: till,
    datum: fran || till || cleanFieldText(rawEv.datum),
    ort: cleanFieldText(rawEv.ort),
    kalla: cleanFieldText(rawEv.kalla),
    kallaVal: rawEv.kallaVal ?? "",
    dokument: cleanFieldText(rawEv.dokument),
    dokumentFil: rawEv.dokumentFil ?? null,
    personKoppling: cleanFieldText(rawEv.personKoppling),
    personKopplingId: rawEv.personKopplingId ?? null,
  };
}

function sortActChronologically(rec: ExtendedAktRecord): ExtendedAktRecord {
  const normalizedEvents = (rec.handelser ?? []).map(normalizeEvent);
  const sortedEvents = [...normalizedEvents].sort((a, b) => {
    const da = parseSortableDate(a.franDatum || a.datum || a.tillDatum);
    const db = parseSortableDate(b.franDatum || b.datum || b.tillDatum);
    if (da !== db) return da - db;
    const ta = parseSortableDate(a.tillDatum || a.franDatum || a.datum);
    const tb = parseSortableDate(b.tillDatum || b.franDatum || b.datum);
    return ta - tb;
  });

  const normalizedResidences = (rec.bostader ?? []).map((b) => ({
    ...b,
    kalla: cleanFieldText(b.kalla),
    dokument: cleanFieldText(b.dokument),
    dokumentFil: b.dokumentFil ?? null,
  }));

  const sortedResidences = [...normalizedResidences].sort((a, b) => {
    const ya = parseSortableDate(a.franAr || a.tillAr);
    const yb = parseSortableDate(b.franAr || b.tillAr);
    if (ya !== yb) return ya - yb;
    const ta = parseSortableDate(a.tillAr || a.franAr);
    const tb = parseSortableDate(b.tillAr || b.franAr);
    return ta - tb;
  });

  const normalizedRelations = (rec.relationer ?? []).map((rel) => ({
    ...rel,
    roll: normalizeRelationRole(rel.roll),
    typ: normalizeRelationType(rel.typ),
    kalla: cleanFieldText(rel.kalla),
    dokument: cleanFieldText(rel.dokument),
    dokumentFil: rel.dokumentFil ?? null,
  }));

  const normalizedState =
    !rec.tillstand || rec.tillstand === "Utkast" ? "Aktiv" : rec.tillstand;

  return {
    ...rec,
    tillstand: normalizedState,
    personId: cleanSnCode(rec.personId, rec.id),
    flicknamn: cleanFieldText(rec.flicknamn),
    identitetKalla: cleanFieldText(rec.identitetKalla),
    identitetDokument: cleanFieldText(rec.identitetDokument),
    identitetDokumentFil: rec.identitetDokumentFil ?? null,
    todos: Array.isArray(rec.todos) ? rec.todos : [],
    handelser: sortedEvents,
    bostader: sortedResidences,
    relationer: normalizedRelations,
  };
}

function buildEmptyPersonRecord(nextId: number): ExtendedAktRecord {
  const stamp = nowStamp();
  const safeId = Number.isFinite(nextId) && nextId > 0 ? Math.floor(nextId) : 1;
  const snCode = `SN-${String(safeId).padStart(4, "0")}`;
  return sortActChronologically({
    id: safeId,
    personId: snCode,
    fnamn: "",
    mnamn: "",
    enamn: "",
    tnamn: "",
    flicknamn: "",
    altnamn: "",
    kon: "Okänt",
    levnadsstatus: "Okänt",
    integritet: "Intern",
    visningsnamn: "",
    tillstand: "Aktiv",
    skapad: stamp,
    andrad: stamp,
    ansvarig: "JN",
    tradNamn: "Huvudträd",
    antalPersonerITradet: 1,
    uppskattadRelation: "",
    delatCm: 0,
    segment: 0,
    langstaSegmentCm: 0,
    icw: 0,
    kitId: "",
    testTyp: "Autosomal (auDNA)",
    haplogrupp: "",
    totalCm: "",
    klusterChips: [],
    dnaAnteckning: "",
    forskningsanteckningar: "",
    todos: [],
    identitetKalla: "",
    identitetDokument: "",
    identitetDokumentFil: null,
    handelser: [],
    bostader: [],
    relationer: [],
    kallor: [],
    logg: [
      {
        id: `log-new-${Date.now()}`,
        tid: stamp,
        aktor: "JN",
        text: `Personakt ${snCode} skapad`,
        fet: true,
      },
    ],
  });
}

function readUppdragListFromStorage(): TodoItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(UPPDRAG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((x) => x && typeof x.text === "string")
        .map((x, i) => ({
          id: String(x.id ?? `uppdrag-${i}`),
          text: String(x.text),
          done: Boolean(x.done),
        }));
    }
  } catch {
    // Ignorera trasig localStorage
  }
  return [];
}

function writeUppdragListToStorage(items: TodoItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(UPPDRAG_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignorera kvotfel
  }
}

function getPersonLabel(rec: ExtendedAktRecord): string {
  return (
    rec.visningsnamn ||
    [rec.fnamn, rec.mnamn, rec.enamn].filter(Boolean).join(" ") ||
    cleanSnCode(rec.personId, rec.id)
  );
}

export default function PersonsClient({
  initialRecords,
  initialError,
  initialId = null,
}: {
  initialRecords: AktRecord[];
  initialError: string | null;
  initialId?: string | null;
}) {
  const normalizedInitial = useMemo(() => {
    const cleaned: ExtendedAktRecord[] = initialRecords.map((rec, idx) => {
      const copy: ExtendedAktRecord = JSON.parse(JSON.stringify(rec));
      const validId =
        Number.isFinite(Number(copy.id)) && Number(copy.id) > 0
          ? Number(copy.id)
          : idx + 1;
      copy.id = validId;
      copy.personId = cleanSnCode(copy.personId, validId);
      return sortActChronologically(copy);
    });
    return cleaned;
  }, [initialRecords]);

  const resolveInitialRecord = (
    list: ExtendedAktRecord[],
    rawId: string | null | undefined
  ): ExtendedAktRecord | null => {
    if (list.length === 0) return null;
    if (rawId) {
      const trimmed = String(rawId).trim();
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        const byNum = list.find((r) => Number(r.id) === num);
        if (byNum) return byNum;
      }
      const bySn = list.find(
        (r) => String(r.personId ?? "").trim().toLowerCase() === trimmed.toLowerCase()
      );
      if (bySn) return bySn;
    }
    return list[0];
  };

  const initialMatched = resolveInitialRecord(normalizedInitial, initialId);
  const [records, setRecords] = useState<ExtendedAktRecord[]>(normalizedInitial);
  const [selectedId, setSelectedId] = useState<number>(
    initialMatched?.id ?? normalizedInitial[0]?.id ?? 1
  );
  const [draft, setDraft] = useState<ExtendedAktRecord | null>(
    initialMatched
      ? sortActChronologically(JSON.parse(JSON.stringify(initialMatched)))
      : null
  );

  useEffect(() => {
    if (!initialId) return;
    const target = resolveInitialRecord(records, initialId);
    if (target && target.id !== selectedId) {
      setSelectedId(target.id);
    }
  }, [initialId, records, selectedId]);

  const [viewMode, setViewMode] = useState<"edit" | "card">("edit");
  const [saving, setSaving] = useState(false);
  const [hasPendingSave, setHasPendingSave] = useState(false);
  const [search, setSearch] = useState("");
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [newTodoText, setNewTodoText] = useState("");
  const [statusMsg, setStatusMsg] = useState(
    initialError ?? "Autosparar ändringar till databasen"
  );

  const [newClusterChip, setNewClusterChip] = useState("");
  const [editingCluster, setEditingCluster] = useState(false);
  const [newResidentChip, setNewResidentChip] = useState<Record<string, string>>({});
  const [editingResidentId, setEditingResidentId] = useState<string | null>(null);

  const [evLinkSearch, setEvLinkSearch] = useState<Record<string, string>>({});
  const [evLinkOpenId, setEvLinkOpenId] = useState<string | null>(null);

  const [relSearch, setRelSearch] = useState<Record<string, string>>({});
  const [relOpenId, setRelOpenId] = useState<string | null>(null);

  const [srcNamn, setSrcNamn] = useState("");
  const [srcTyp, setSrcTyp] = useState<string>("Kyrkobok");
  const [srcRef, setSrcRef] = useState("");
  const [srcDatum, setSrcDatum] = useState(todayStr());
  const [srcFil, setSrcFil] = useState("");
  const [srcFilData, setSrcFilData] = useState<StoredDoc | null>(null);
  const [srcCitat, setSrcCitat] = useState("");

  const srcFileInputRef = useRef<HTMLInputElement | null>(null);
  const idFileInputRef = useRef<HTMLInputElement | null>(null);
  const skipNextAutoSave = useRef(true);

  const syncTodosWithUppdragslista = useCallback((actTodos: TodoItem[]): TodoItem[] => {
    const shared = readUppdragListFromStorage();
    const baseList: TodoItem[] =
      actTodos.length > 0 ? actTodos : shared.length > 0 ? shared : [];
    writeUppdragListToStorage(baseList);
    return baseList;
  }, []);

  const activeSaved = useMemo(
    () => records.find((r) => r.id === selectedId) ?? records[0] ?? null,
    [records, selectedId]
  );

  useEffect(() => {
    if (activeSaved) {
      skipNextAutoSave.current = true;
      const copy: ExtendedAktRecord = sortActChronologically(
        JSON.parse(JSON.stringify(activeSaved))
      );
      copy.todos = syncTodosWithUppdragslista(copy.todos ?? []);
      setDraft(copy);
      setEditingCluster(false);
      setEditingResidentId(null);
      setHasPendingSave(false);
      setStatusMsg("Synkad med sparad personakt");
    }
  }, [activeSaved, syncTodosWithUppdragslista]);

  const searchMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return records
      .filter((r) => {
        const full =
          `${r.fnamn} ${r.mnamn} ${r.enamn} ${r.tnamn} ${r.flicknamn} ${r.visningsnamn}`.toLowerCase();
        return (
          full.includes(q) ||
          r.personId.toLowerCase().includes(q) ||
          r.tradNamn.toLowerCase().includes(q) ||
          r.klusterChips.some((c) => c.toLowerCase().includes(q)) ||
          String(r.id).includes(q)
        );
      })
      .slice(0, MAX_DROPDOWN_ITEMS);
  }, [records, search]);

  const selectPersonFromSearch = (person: ExtendedAktRecord) => {
    setSelectedId(person.id);
    setSearch(getPersonLabel(person));
    setSearchDropdownOpen(false);
  };

  const persistRecord = useCallback(async (record: ExtendedAktRecord): Promise<boolean> => {
    const sb = getSupabase();
    if (!sb) {
      setStatusMsg(supabaseConfigError() ?? "Supabase saknas");
      return false;
    }
    const cleanRec = sortActChronologically(record);
    setSaving(true);
    const { error } = await sb
      .from("potatiskord_personakter")
      .upsert({ id: cleanRec.id, data: cleanRec, updated_at: new Date().toISOString() });
    setSaving(false);
    if (error) {
      setStatusMsg(`Kunde inte spara: ${error.message}`);
      return false;
    }
    return true;
  }, []);

  const commitDraftSave = useCallback(
    async (isAuto = false, pruneEmptyRelations = true) => {
      if (!draft) return;
      const stamp = nowStamp();
      const display =
        draft.visningsnamn.trim() ||
        buildTreeDisplayName(draft) ||
        `Person #${draft.id}`;

      const syncedTodos = syncTodosWithUppdragslista(draft.todos ?? []);
      const validRelations = pruneEmptyRelations
        ? (draft.relationer ?? []).filter((rel) => Boolean(rel.person?.trim()))
        : draft.relationer ?? [];

      const updated: ExtendedAktRecord = sortActChronologically({
        ...draft,
        personId: cleanSnCode(draft.personId, draft.id),
        visningsnamn: display,
        relationer: validRelations,
        todos: syncedTodos,
        tillstand: "Aktiv",
        andrad: stamp,
        logg: isAuto
          ? draft.logg
          : [
              {
                id: `log-${Date.now()}`,
                tid: stamp,
                aktor: draft.ansvarig || "JN",
                text: "Personakt sparad",
                fet: true,
              },
              ...draft.logg,
            ],
      });

      if (!(await persistRecord(updated))) return;
      setHasPendingSave(false);
      setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      if (!isAuto || pruneEmptyRelations) {
        skipNextAutoSave.current = true;
        setDraft(updated);
      }
      setStatusMsg(isAuto ? `Autosparat (${stamp})` : `Personakt sparad (${stamp})`);
    },
    [draft, persistRecord, syncTodosWithUppdragslista]
  );

  useEffect(() => {
    if (!draft) return;
    if (skipNextAutoSave.current) {
      skipNextAutoSave.current = false;
      return;
    }
    setHasPendingSave(true);
    const timer = setTimeout(() => {
      void commitDraftSave(true, false);
    }, 900);
    return () => clearTimeout(timer);
  }, [draft, commitDraftSave]);

  const handleSave = async () => {
    await commitDraftSave(false, true);
  };

  const handleCancel = () => {
    if (!activeSaved) return;
    skipNextAutoSave.current = true;
    const copy = sortActChronologically(JSON.parse(JSON.stringify(activeSaved)));
    copy.todos = syncTodosWithUppdragslista(copy.todos ?? []);
    setDraft(copy);
    setHasPendingSave(false);
    setStatusMsg("Ändringar återställda");
  };

  const handleReload = async () => {
    const sb = getSupabase();
    if (!sb) {
      setStatusMsg(supabaseConfigError() ?? "Supabase saknas");
      return;
    }
    const { data, error } = await sb
      .from("potatiskord_personakter")
      .select("data")
      .order("id");
    if (error) {
      setStatusMsg(`Kunde inte läsa: ${error.message}`);
      return;
    }
    const rows = (data ?? []).map((r, idx) => {
      const rec = r.data as ExtendedAktRecord;
      const validId =
        Number.isFinite(Number(rec.id)) && Number(rec.id) > 0 ? Number(rec.id) : idx + 1;
      return sortActChronologically({
        ...rec,
        id: validId,
        personId: cleanSnCode(rec.personId, validId),
      });
    });
    setRecords(rows);
    const targetId = rows.find((r) => r.id === selectedId)?.id ?? rows[0]?.id ?? 1;
    setSelectedId(targetId);
    const chosen = rows.find((r) => r.id === targetId) ?? rows[0];
    if (chosen) {
      skipNextAutoSave.current = true;
      const copy: ExtendedAktRecord = JSON.parse(JSON.stringify(chosen));
      copy.todos = syncTodosWithUppdragslista(copy.todos ?? []);
      setDraft(copy);
    }
    setStatusMsg("Läste om och sorterade datum från databasen");
  };

  const handleCreateNewPerson = async () => {
    const maxId = records.reduce((acc, r) => (r.id > acc ? r.id : acc), 0);
    const maxSnNum = records.reduce((acc, r) => {
      const m = cleanSnCode(r.personId, r.id).match(/SN-(\d+)/i);
      const n = m ? parseInt(m[1], 10) : r.id;
      return Number.isFinite(n) && n > acc ? n : acc;
    }, maxId);
    const nextNum = Math.max(maxId, maxSnNum) + 1;
    const created = buildEmptyPersonRecord(nextNum);

    skipNextAutoSave.current = true;
    setRecords((prev) => [...prev, created]);
    setSelectedId(created.id);
    setDraft(created);
    setViewMode("edit");

    const ok = await persistRecord(created);
    setStatusMsg(
      ok
        ? `Skapade ${created.personId} – fyll i namn och uppgifter`
        : `Skapade ${created.personId} lokalt (kontrollera databasanslutning)`
    );
  };

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  useEffect(() => {
    setDeleteConfirmOpen(false);
    setDeleteConfirmText("");
  }, [selectedId]);

  const executeDeleteCurrentPerson = async () => {
    if (!draft) return;
    if (deleteConfirmText.trim() !== "RADERA") {
      setStatusMsg('Skriv RADERA för att bekräfta borttagning av personakten');
      return;
    }

    const label = getPersonLabel(draft);
    const code = cleanSnCode(draft.personId, draft.id);

    const sb = getSupabase();
    if (sb) {
      const { error } = await sb
        .from("potatiskord_personakter")
        .delete()
        .eq("id", draft.id);
      if (error) {
        setStatusMsg(`Kunde inte ta bort i databasen: ${error.message}`);
        return;
      }
    }

    const remaining = records.filter((r) => r.id !== draft.id);
    setRecords(remaining);
    setDeleteConfirmOpen(false);
    setDeleteConfirmText("");
    const nextRec = remaining[0] ?? null;
    skipNextAutoSave.current = true;
    if (nextRec) {
      setSelectedId(nextRec.id);
      setDraft(sortActChronologically(JSON.parse(JSON.stringify(nextRec))));
    } else {
      setDraft(null);
    }
    setStatusMsg(`Personakt "${label}" (${code}) borttagen`);
  };

  const handleFileSelected = (
    file: File | undefined,
    onSaved: (docName: string, docObj: StoredDoc | null) => void
  ) => {
    if (!file) return;
    if (file.size > MAX_STORED_DOC_BYTES) {
      setStatusMsg(`Filen "${file.name}" är för stor för databasen (max 1,5 MB).`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : undefined;
      const docObj: StoredDoc = {
        name: file.name,
        type: file.type,
        size: file.size,
        dataUrl,
      };
      onSaved(file.name, docObj);
      setStatusMsg(`Dokument "${file.name}" sparat i akten`);
    };
    reader.readAsDataURL(file);
  };

  const applyIdentityChange = (patch: Partial<ExtendedAktRecord>) => {
    if (!draft) return;
    const next: ExtendedAktRecord = {
      ...draft,
      ...patch,
    };
    if (typeof patch.fnamn === "string") {
      next.tnamn = patch.fnamn;
    }
    if (
      typeof patch.fnamn === "string" ||
      typeof patch.enamn === "string" ||
      typeof patch.tnamn === "string" ||
      Array.isArray(patch.handelser)
    ) {
      next.visningsnamn = buildTreeDisplayName(next);
    }
    setDraft(next);
  };

  const addEvent = () => {
    if (!draft) return;
    setDraft({
      ...draft,
      handelser: [
        ...draft.handelser,
        {
          id: `ev-${Date.now()}`,
          typ: "Födelse",
          egenTyp: "",
          ovrigtInfo: "",
          datum: "",
          franDatum: "",
          tillDatum: "",
          datumtyp: "Exakt",
          ort: "",
          kalla: "",
          kallaVal: "",
          dokument: "",
          dokumentFil: null,
          personKoppling: "",
          personKopplingId: null,
          konfidens: "Trolig",
        },
      ],
    });
  };

  const addResidence = () => {
    if (!draft) return;
    setDraft({
      ...draft,
      bostader: [
        ...draft.bostader,
        {
          id: `res-${Date.now()}`,
          franAr: "",
          tillAr: "",
          adress: "",
          ort: "",
          lan: "",
          forsamling: "",
          koordinater: "",
          medboende: [],
          kalla: "",
          dokument: "",
          dokumentFil: null,
        },
      ],
    });
  };

  const addRelationRow = () => {
    if (!draft) return;
    setDraft({
      ...draft,
      relationer: [
        ...draft.relationer,
        {
          id: `rel-${Date.now()}`,
          roll: "Mamma",
          person: "",
          typ: "Biologisk",
          ar: "",
          kalla: "",
          dokument: "",
          dokumentFil: null,
        },
      ],
    });
  };

  const handleLinkExistingPerson = (relId: string, targetPersonIdStr: string) => {
    if (!draft) return;
    const targetId = Number(targetPersonIdStr);
    const chosenPerson = records.find((r) => r.id === targetId);
    if (!chosenPerson) return;

    const chosenName = getPersonLabel(chosenPerson);
    const chosenSn = cleanSnCode(chosenPerson.personId, chosenPerson.id);

    setDraft({
      ...draft,
      relationer: draft.relationer.map((x) =>
        x.id === relId ? { ...x, person: chosenName, kalla: chosenSn } : x
      ),
    });
    setStatusMsg(`Kopplade ${chosenName} (${chosenSn})`);
  };

  const addSource = () => {
    if (!draft || !srcNamn.trim()) return;
    const stamp = nowStamp();
    const row: SourceRow & { dokumentFil?: StoredDoc | null } = {
      id: `src-${Date.now()}`,
      namn: srcNamn.trim(),
      typ: srcTyp,
      referens: srcRef.trim() || "—",
      dokument: srcFil || "— ingen fil",
      dokumentFil: srcFilData,
      atkomst: srcDatum || todayStr(),
      citat: srcCitat.trim(),
    };
    setDraft({
      ...draft,
      kallor: [...draft.kallor, row],
      logg: [
        {
          id: `log-${Date.now()}`,
          tid: stamp,
          aktor: draft.ansvarig || "JN",
          text: `Källa "${row.namn}" tillagd`,
        },
        ...draft.logg,
      ],
    });
    setSrcNamn("");
    setSrcRef("");
    setSrcFil("");
    setSrcFilData(null);
    setSrcCitat("");
    setStatusMsg("Källa och dokument tillagda i akten");
  };

  const commitClusterChip = () => {
    if (!draft) return;
    const val = newClusterChip.trim();
    setNewClusterChip("");
    setEditingCluster(false);
    if (!val || isUnreasonableText(val) || draft.klusterChips.includes(val)) return;
    setDraft({
      ...draft,
      klusterChips: [...draft.klusterChips, val],
      logg: [
        {
          id: `log-${Date.now()}`,
          tid: nowStamp(),
          aktor: draft.ansvarig || "JN",
          text: `Lade till kluster ${val}`,
        },
        ...draft.logg,
      ],
    });
  };

  const commitResidentChip = (resId: string) => {
    if (!draft) return;
    const val = (newResidentChip[resId] || "").trim();
    setNewResidentChip({ ...newResidentChip, [resId]: "" });
    setEditingResidentId(null);
    if (!val) return;
    setDraft({
      ...draft,
      bostader: draft.bostader.map((b) =>
        b.id === resId ? { ...b, medboende: [...b.medboende, val] } : b
      ),
    });
  };

  const updateDraftTodos = (nextTodos: TodoItem[]) => {
    if (!draft) return;
    const synced = syncTodosWithUppdragslista(nextTodos);
    setDraft({
      ...draft,
      todos: synced,
    });
  };

  const addTodo = () => {
    if (!draft || !newTodoText.trim()) return;
    const item: TodoItem = {
      id: `todo-${Date.now()}`,
      text: newTodoText.trim(),
      done: false,
    };
    updateDraftTodos([...(draft.todos ?? []), item]);
    setNewTodoText("");
  };

  const fullDisplayName = draft ? getPersonLabel(draft) : "";

  const sourcedCount = draft
    ? draft.handelser.filter((h) => h.kalla.trim() || (h.dokument ?? "").trim()).length +
      draft.relationer.filter((r) => r.kalla.trim() || (r.dokument ?? "").trim()).length +
      draft.bostader.filter((b) => b.kalla.trim() || (b.dokument ?? "").trim()).length +
      (draft.identitetKalla?.trim() || draft.identitetDokument?.trim() ? 1 : 0) +
      draft.kallor.length
    : 0;
  const totalCheckItems = draft
    ? Math.max(
        1,
        draft.handelser.length +
          draft.relationer.length +
          draft.bostader.length +
          draft.kallor.length +
          1
      )
    : 1;
  const sourcePct = Math.min(100, Math.round((sourcedCount / totalCheckItems) * 100));

  const hasDnaData = Boolean(
    draft &&
      (draft.kitId.trim() ||
        draft.haplogrupp.trim() ||
        draft.totalCm.trim() ||
        draft.dnaAnteckning.trim() ||
        draft.delatCm > 0 ||
        draft.klusterChips.length > 0)
  );

  const activeDarkBtnStyle: React.CSSProperties = {
    backgroundColor: "#111827",
    color: "#ffffff",
    borderColor: "#111827",
  };

  const cardGridStyle: React.CSSProperties = {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    gap: "14px",
  };

  const fieldBoxStyle: React.CSSProperties = {
    display: "flex",
    flexDirection: "column",
    gap: "5px",
    minWidth: 0,
  };

  const cardLabelStyle: React.CSSProperties = {};

  const cardHeadingStyle: React.CSSProperties = {};

  const inlineFieldLabelStyle: React.CSSProperties = {
    fontSize: "12px",
    whiteSpace: "nowrap",
  };

  const thickControlStyle: React.CSSProperties = {
    width: "100%",
    minHeight: "38px",
    padding: "7px 10px",
    fontSize: "13px",
    lineHeight: 1.35,
    boxSizing: "border-box",
    minWidth: 0,
  };

  const thickTextareaStyle: React.CSSProperties = {
    width: "100%",
    minHeight: "76px",
    padding: "9px 11px",
    fontSize: "13px",
    lineHeight: 1.45,
    boxSizing: "border-box",
    minWidth: 0,
  };

  const itemDividerStyle: React.CSSProperties = {
    border: 0,
    borderTop: "1px solid #d1d5db",
    margin: "4px 0",
  };

  const renderDocPicker = (
    currentDoc: string | undefined,
    onSaved: (fileName: string, docObj: StoredDoc | null) => void
  ) => (
    <label
      className="pa-btn"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "38px",
        padding: "6px 10px",
        fontSize: "11px",
        cursor: "pointer",
        maxWidth: "165px",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      }}
      title={currentDoc || "Välj dokumentfil"}
    >
      <input
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.txt"
        style={{ display: "none" }}
        onChange={(e) => handleFileSelected(e.target.files?.[0], onSaved)}
      />
      {currentDoc ? `Doc: ${currentDoc}` : "+ Dokument"}
    </label>
  );

  const cleanCardTree = draft ? cleanFieldText(draft.tradNamn) : "";
  const cleanCardClusters = draft
    ? (draft.klusterChips ?? []).map((c) => cleanFieldText(c)).filter(Boolean)
    : [];

  return (
    <>
      <style>{`
        @media print {
          header, nav, .pa-topbar, .pa-subbar, .pa-no-print {
            display: none !important;
          }
          .pa-print-card {
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
          }
        }
      `}</style>

      <div className="pa-no-print">
        <Topbar />
      </div>

      <div className="pa-subbar pa-no-print">
        <div className="pa-crumb">
          Personakter<span className="pa-sep">/</span>
          <b>{fullDisplayName}</b>
          <span className="pa-sep">/</span>
          {viewMode === "card" ? "Kortvy" : "Redigera"}
        </div>
        {draft && (
          <span className="pa-pill pa-pill--dna">
            {hasDnaData
              ? cleanCardClusters.length > 0
                ? "DNA & kluster"
                : "DNA registrerat"
              : "Inget DNA"}
          </span>
        )}
        <span className="pa-spacer" />
        {draft && !deleteConfirmOpen && (
          <button
            type="button"
            className="pa-btn-ghost"
            onClick={() => {
              setDeleteConfirmOpen(true);
              setDeleteConfirmText("");
            }}
          >
            Ta bort akt
          </button>
        )}
        {draft && deleteConfirmOpen && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder='Skriv "RADERA"'
              aria-label='Skriv "RADERA" för att bekräfta borttagning'
              style={{ width: 110, padding: "4px 8px", fontSize: 12 }}
            />
            <button
              type="button"
              className="pa-btn-ghost"
              disabled={deleteConfirmText.trim() !== "RADERA"}
              onClick={() => void executeDeleteCurrentPerson()}
            >
              Bekräfta radering
            </button>
            <button
              type="button"
              className="pa-btn-ghost"
              onClick={() => {
                setDeleteConfirmOpen(false);
                setDeleteConfirmText("");
              }}
            >
              Avbryt
            </button>
          </span>
        )}
        <button
          type="button"
          className="pa-btn"
          style={viewMode === "edit" ? activeDarkBtnStyle : undefined}
          onClick={() => setViewMode("edit")}
        >
          Redigera
        </button>
        <button
          type="button"
          className="pa-btn"
          style={viewMode === "card" ? activeDarkBtnStyle : undefined}
          onClick={() => setViewMode("card")}
        >
          Kortvy
        </button>
        {viewMode === "card" && (
          <button
            type="button"
            className="pa-btn"
            style={activeDarkBtnStyle}
            onClick={() => window.print()}
          >
            Skriv ut kort
          </button>
        )}
        <button type="button" className="pa-btn" onClick={() => void handleReload()}>
          Ladda om
        </button>
        {draft && (
          <span className="pa-mono pa-muted">{cleanSnCode(draft.personId, draft.id)}</span>
        )}
      </div>

      <div
        className="pa-subbar pa-no-print"
        style={{ gap: "10px", flexWrap: "wrap", position: "relative" }}
      >
        <strong style={{ fontSize: "12px" }}>Personregister ({records.length}):</strong>
        <button
          type="button"
          className="pa-btn"
          style={{ ...activeDarkBtnStyle, height: "34px", fontSize: "12px" }}
          onClick={() => void handleCreateNewPerson()}
        >
          + Ny personakt
        </button>

        <div style={{ position: "relative", width: "260px" }}>
          <input
            type="text"
            value={search}
            onFocus={() => setSearchDropdownOpen(true)}
            onBlur={() => {
              setTimeout(() => setSearchDropdownOpen(false), 160);
            }}
            onChange={(e) => {
              setSearch(e.target.value);
              setSearchDropdownOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && searchMatches[0]) {
                e.preventDefault();
                selectPersonFromSearch(searchMatches[0]);
              }
              if (e.key === "Escape") {
                setSearchDropdownOpen(false);
              }
            }}
            placeholder="Sök namn eller SN-nummer..."
            style={{ width: "100%", height: "34px", fontSize: "12px", padding: "0 10px" }}
          />

          {searchDropdownOpen && search.trim().length > 0 && (
            <div
              style={{
                position: "absolute",
                top: "34px",
                left: 0,
                right: 0,
                backgroundColor: "#ffffff",
                border: "1px solid #d1d5db",
                borderTop: "none",
                borderRadius: "0 0 6px 6px",
                boxShadow: "0 8px 20px rgba(0, 0, 0, 0.12)",
                zIndex: 40,
                maxHeight: "240px",
                overflowY: "auto",
              }}
            >
              {searchMatches.length > 0 ? (
                searchMatches.map((p) => {
                  const label = getPersonLabel(p);
                  const isSelected = p.id === selectedId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectPersonFromSearch(p);
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        width: "100%",
                        padding: "8px 10px",
                        textAlign: "left",
                        border: "none",
                        borderBottom: "1px solid #f3f4f6",
                        backgroundColor: isSelected ? "#f3f4f6" : "#ffffff",
                        cursor: "pointer",
                        fontSize: "12px",
                      }}
                    >
                      <span>
                        <b>{label}</b>
                      </span>
                      <span className="pa-mono pa-muted" style={{ fontSize: "11px" }}>
                        {cleanSnCode(p.personId, p.id)}
                      </span>
                    </button>
                  );
                })
              ) : (
                <div style={{ padding: "8px 10px", fontSize: "12px", color: "#6b7280" }}>
                  Inga träffar på &ldquo;{search.trim()}&rdquo;
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {draft && viewMode === "card" ? (
        <div
          className="pa-print-card"
          style={{ maxWidth: "980px", margin: "20px auto", padding: "0 16px" }}
        >
          <section className="pa-section">
            <div className="pa-section-head">
              <div className="pa-section-num">KORT</div>
              <h2 className="pa-section-title">{fullDisplayName}</h2>
            </div>
            <p className="pa-section-desc">
              {cleanSnCode(draft.personId, draft.id)} · Uppdaterad:{" "}
              <span className="pa-mono">{draft.andrad}</span>
            </p>

            <div style={cardGridStyle}>
              {draft.fnamn?.trim() ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Förnamn</label>
                  <div>{draft.fnamn}</div>
                </div>
              ) : null}
              {draft.mnamn?.trim() ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Mellannamn</label>
                  <div>{draft.mnamn}</div>
                </div>
              ) : null}
              {draft.enamn?.trim() ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Efternamn</label>
                  <div>{draft.enamn}</div>
                </div>
              ) : null}
              {draft.tnamn?.trim() ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Tilltalsnamn</label>
                  <div>{draft.tnamn}</div>
                </div>
              ) : null}
              {draft.flicknamn?.trim() ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Födelsenamn</label>
                  <div>{draft.flicknamn}</div>
                </div>
              ) : null}
              {draft.altnamn?.trim() ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Alternativa stavningar</label>
                  <div>{draft.altnamn}</div>
                </div>
              ) : null}
              {draft.kon && draft.kon !== "Okänt" ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Kön</label>
                  <div>{draft.kon}</div>
                </div>
              ) : null}
              {draft.levnadsstatus && draft.levnadsstatus !== "Okänt" ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Levnadsstatus</label>
                  <div>{draft.levnadsstatus}</div>
                </div>
              ) : null}
              {draft.integritet?.trim() ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Integritet</label>
                  <div>{draft.integritet}</div>
                </div>
              ) : null}
              {draft.visningsnamn?.trim() ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Visas i trädet</label>
                  <div>{draft.visningsnamn}</div>
                </div>
              ) : null}
              {cleanCardTree ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Träd</label>
                  <div>{cleanCardTree}</div>
                </div>
              ) : null}
              {draft.identitetKalla?.trim() || draft.identitetDokument?.trim() ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Källa / dokument (Identitet)</label>
                  <div>
                    {[
                      draft.identitetKalla?.trim() ? `Källa: ${draft.identitetKalla.trim()}` : "",
                      draft.identitetDokument?.trim()
                        ? `Doc: ${draft.identitetDokument.trim()}`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
              ) : null}
              {hasDnaData ? (
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>DNA</label>
                  <div>
                    {[
                      draft.testTyp?.trim() || "",
                      draft.kitId?.trim() ? `Kit: ${draft.kitId.trim()}` : "",
                      draft.totalCm?.trim()
                        ? `${draft.totalCm.trim()} cM`
                        : draft.delatCm
                        ? `${draft.delatCm} cM`
                        : "",
                      draft.haplogrupp?.trim() ? `Haplo: ${draft.haplogrupp.trim()}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
              ) : null}
            </div>

            {draft.dnaAnteckning?.trim() ? (
              <div style={{ marginTop: "18px" }}>
                <h3 className="pa-panel-title" style={cardHeadingStyle}>
                  DNA-anteckning
                </h3>
                <p style={{ whiteSpace: "pre-wrap" }}>{draft.dnaAnteckning}</p>
              </div>
            ) : null}

            {draft.handelser.length > 0 && (
              <div style={{ marginTop: "18px" }}>
                <h3 className="pa-panel-title" style={cardHeadingStyle}>
                  Livshändelser
                </h3>
                <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "8px" }}>
                  {draft.handelser.map((ev, idx) => {
                    const span =
                      ev.franDatum || ev.tillDatum
                        ? [ev.franDatum, ev.tillDatum].filter(Boolean).join(" – ")
                        : ev.datum;
                    return (
                      <React.Fragment key={ev.id}>
                        {idx > 0 && <hr style={itemDividerStyle} />}
                        <div>
                          <div>{ev.typ || "Händelse"}</div>
                          <div>
                            {[
                              span,
                              ev.datumtyp,
                              ev.ort,
                              ev.personKoppling ? `Person: ${ev.personKoppling}` : "",
                              ev.ovrigtInfo ? `Övrigt: ${ev.ovrigtInfo}` : "",
                              ev.konfidens,
                              ev.kalla ? `Källa: ${ev.kalla}` : "",
                              ev.dokument ? `Doc: ${ev.dokument}` : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            )}

            {draft.bostader.length > 0 && (
              <div style={{ marginTop: "18px" }}>
                <h3 className="pa-panel-title" style={cardHeadingStyle}>
                  Bostadshistorik
                </h3>
                <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "8px" }}>
                  {draft.bostader.map((b, idx) => {
                    const years = [b.franAr?.trim(), b.tillAr?.trim()].filter(Boolean).join("–");
                    const title = years
                      ? `${years}`
                      : `Bostad ${String(idx + 1).padStart(2, "0")}`;
                    return (
                      <React.Fragment key={b.id}>
                        {idx > 0 && <hr style={itemDividerStyle} />}
                        <div>
                          <div>{title}</div>
                          <div>
                            {[
                              b.adress,
                              b.ort,
                              b.forsamling,
                              b.lan,
                              b.koordinater,
                              b.medboende.length > 0 ? `Medboende: ${b.medboende.join(", ")}` : "",
                              b.kalla ? `Källa: ${b.kalla}` : "",
                              b.dokument ? `Doc: ${b.dokument}` : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            )}

            {draft.kallor.length > 0 && (
              <div style={{ marginTop: "18px" }}>
                <h3 className="pa-panel-title" style={cardHeadingStyle}>
                  Källor
                </h3>
                <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "8px" }}>
                  {draft.kallor.map((src, idx) => (
                    <React.Fragment key={src.id}>
                      {idx > 0 && <hr style={itemDividerStyle} />}
                      <div>
                        <div>{src.namn}</div>
                        <div>
                          {[
                            src.typ,
                            src.referens !== "—" ? src.referens : "",
                            src.dokument !== "— ingen fil" ? src.dokument : "",
                            src.atkomst,
                            src.citat ? `Citat: ${src.citat}` : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </div>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            )}

            {(draft.todos ?? []).length > 0 && (
              <div style={{ marginTop: "18px" }}>
                <h3 className="pa-panel-title" style={cardHeadingStyle}>
                  Todo &amp; Uppdrag
                </h3>
                <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "8px" }}>
                  {(draft.todos ?? []).map((t, idx) => (
                    <React.Fragment key={t.id}>
                      {idx > 0 && <hr style={itemDividerStyle} />}
                      <div>
                        <div>{t.done ? "[Klar]" : "[Pågår]"}</div>
                        <div>{t.text}</div>
                      </div>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            )}

            {draft.forskningsanteckningar?.trim() && (
              <div style={{ marginTop: "18px" }}>
                <h3 className="pa-panel-title" style={cardHeadingStyle}>
                  Forskningsanteckningar
                </h3>
                <p style={{ whiteSpace: "pre-wrap" }}>{draft.forskningsanteckningar}</p>
              </div>
            )}
          </section>
        </div>
      ) : (
        draft && (
          <div style={{ maxWidth: "1180px", margin: "20px auto", padding: "0 16px" }}>
            <section className="pa-section">
              <div className="pa-section-head">
                <div className="pa-section-num">01</div>
                <h2 className="pa-section-title">Identitet</h2>
              </div>
              <p className="pa-section-desc">
                Endast ett namn krävs. Övriga fält kan lämnas tomma och kompletteras senare.
              </p>

              <div style={cardGridStyle}>
                <div style={fieldBoxStyle}>
                  <label htmlFor="fnamn" style={cardLabelStyle}>
                    Förnamn <span className="pa-req">•</span>
                  </label>
                  <input
                    id="fnamn"
                    style={thickControlStyle}
                    type="text"
                    value={draft.fnamn}
                    onChange={(e) => applyIdentityChange({ fnamn: e.target.value })}
                  />
                </div>
                <div style={fieldBoxStyle}>
                  <label htmlFor="mnamn" style={cardLabelStyle}>
                    Mellannamn
                  </label>
                  <input
                    id="mnamn"
                    style={thickControlStyle}
                    type="text"
                    value={draft.mnamn}
                    onChange={(e) => applyIdentityChange({ mnamn: e.target.value })}
                  />
                </div>
                <div style={fieldBoxStyle}>
                  <label htmlFor="enamn" style={cardLabelStyle}>
                    Efternamn <span className="pa-req">•</span>
                  </label>
                  <input
                    id="enamn"
                    style={thickControlStyle}
                    type="text"
                    value={draft.enamn}
                    onChange={(e) => applyIdentityChange({ enamn: e.target.value })}
                  />
                </div>
                <div style={fieldBoxStyle}>
                  <label htmlFor="tnamn" style={cardLabelStyle}>
                    Tilltalsnamn
                  </label>
                  <input
                    id="tnamn"
                    style={thickControlStyle}
                    type="text"
                    value={draft.tnamn}
                    onChange={(e) => applyIdentityChange({ tnamn: e.target.value })}
                  />
                </div>

                <div style={fieldBoxStyle}>
                  <label htmlFor="fodelsenamn" style={cardLabelStyle}>
                    Födelsenamn
                  </label>
                  <input
                    id="fodelsenamn"
                    style={thickControlStyle}
                    type="text"
                    value={draft.flicknamn}
                    onChange={(e) => setDraft({ ...draft, flicknamn: e.target.value })}
                  />
                </div>
                <div style={fieldBoxStyle}>
                  <label htmlFor="altnamn" style={cardLabelStyle}>
                    Alternativa stavningar
                  </label>
                  <input
                    id="altnamn"
                    style={thickControlStyle}
                    type="text"
                    value={draft.altnamn}
                    onChange={(e) => setDraft({ ...draft, altnamn: e.target.value })}
                  />
                  <div className="pa-hint">Separera med semikolon.</div>
                </div>
                <div style={fieldBoxStyle}>
                  <label htmlFor="kon" style={cardLabelStyle}>
                    Kön
                  </label>
                  <select
                    id="kon"
                    style={thickControlStyle}
                    value={draft.kon}
                    onChange={(e) => setDraft({ ...draft, kon: e.target.value })}
                  >
                    <option>Okänt</option>
                    <option>Kvinna</option>
                    <option>Man</option>
                    <option>Annat</option>
                  </select>
                </div>
                <div style={fieldBoxStyle}>
                  <label htmlFor="levstatus" style={cardLabelStyle}>
                    Levnadsstatus
                  </label>
                  <select
                    id="levstatus"
                    style={thickControlStyle}
                    value={draft.levnadsstatus}
                    onChange={(e) => setDraft({ ...draft, levnadsstatus: e.target.value })}
                  >
                    <option>Okänt</option>
                    <option>Avliden</option>
                    <option>Levande</option>
                  </select>
                </div>

                <div style={fieldBoxStyle}>
                  <label htmlFor="integritet" style={cardLabelStyle}>
                    Integritet
                  </label>
                  <select
                    id="integritet"
                    style={thickControlStyle}
                    value={draft.integritet}
                    onChange={(e) => setDraft({ ...draft, integritet: e.target.value })}
                  >
                    <option>Intern</option>
                    <option>Publik</option>
                    <option>Privat / levande person</option>
                  </select>
                </div>
                <div style={fieldBoxStyle}>
                  <label htmlFor="visningsnamn" style={cardLabelStyle}>
                    Visas i trädet
                  </label>
                  <input
                    id="visningsnamn"
                    style={thickControlStyle}
                    type="text"
                    value={draft.visningsnamn}
                    onChange={(e) => applyIdentityChange({ visningsnamn: e.target.value })}
                  />
                </div>
                <div style={fieldBoxStyle}>
                  <label htmlFor="personid" style={cardLabelStyle}>
                    SN-nummer / Person-ID
                  </label>
                  <input
                    id="personid"
                    className="pa-mono"
                    style={thickControlStyle}
                    type="text"
                    value={cleanSnCode(draft.personId, draft.id)}
                    readOnly
                    disabled
                  />
                </div>
                <div style={fieldBoxStyle}>
                  <label htmlFor="id-kalla" style={cardLabelStyle}>
                    Källa / dokument (Identitet)
                  </label>
                  <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                    <input
                      id="id-kalla"
                      style={{ ...thickControlStyle, flex: 1 }}
                      type="text"
                      autoComplete="off"
                      value={draft.identitetKalla ?? ""}
                      placeholder="Källa för identitet"
                      onChange={(e) =>
                        setDraft({ ...draft, identitetKalla: e.target.value })
                      }
                    />
                    <input
                      ref={idFileInputRef}
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.txt"
                      style={{ display: "none" }}
                      onChange={(e) =>
                        handleFileSelected(e.target.files?.[0], (docName, docObj) =>
                          setDraft({
                            ...draft,
                            identitetDokument: docName,
                            identitetDokumentFil: docObj,
                          })
                        )
                      }
                    />
                    <button
                      type="button"
                      className="pa-btn"
                      style={{ height: "38px", fontSize: "11px", whiteSpace: "nowrap" }}
                      onClick={() => idFileInputRef.current?.click()}
                    >
                      {draft.identitetDokument
                        ? `Doc: ${draft.identitetDokument}`
                        : "+ Dokument"}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <section className="pa-section">
              <div className="pa-section-head">
                <div className="pa-section-num">02</div>
                <h2 className="pa-section-title">Livshändelser</h2>
              </div>
              <p className="pa-section-desc">
                Välj typ i rullistan (eller Övrigt för egen typ) och ange datum (ÅÅÅÅ-MM-DD eller ÅÅÅÅ). Sorteras automatiskt i datumordning.
              </p>

              <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
                {draft.handelser.map((ev, evIdx) => {
                  const isPreset = (PRESET_EVENT_TYPES as readonly string[]).includes(ev.typ);
                  const isOther =
                    ev.typ === "Övrigt" ||
                    Boolean(ev.egenTyp && ev.egenTyp.trim().length > 0) ||
                    !isPreset;
                  const dropdownValue = isOther ? "Övrigt" : ev.typ;
                  const customTextValue = ev.egenTyp ?? (!isPreset ? ev.typ : "");
                  const matchedSource = draft.kallor.some((k) => k.namn === ev.kalla);
                  const sourceSelectVal =
                    ev.kallaVal === "__custom__"
                      ? "__custom__"
                      : matchedSource
                      ? ev.kalla
                      : ev.kalla
                      ? "__custom__"
                      : "";

                  const linkCandidates = records.filter((r) => r.id !== draft.id);
                  const rawLinkQuery = evLinkSearch[ev.id] ?? ev.personKoppling ?? "";
                  const linkQ = rawLinkQuery.trim().toLowerCase();
                  const filteredLinkCandidates = (
                    linkQ
                      ? linkCandidates.filter((r) => {
                          const lbl = getPersonLabel(r).toLowerCase();
                          const sn = cleanSnCode(r.personId, r.id).toLowerCase();
                          return lbl.includes(linkQ) || sn.includes(linkQ);
                        })
                      : linkCandidates
                  ).slice(0, MAX_DROPDOWN_ITEMS);
                  const isLinkOpen = evLinkOpenId === ev.id;

                  return (
                    <React.Fragment key={ev.id}>
                      {evIdx > 0 && <hr style={itemDividerStyle} />}
                      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                        <div className="pa-table-wrap">
                          <table className="pa-table">
                            <thead>
                              <tr>
                                <th>Typ</th>
                                <th>Datum</th>
                                <th>Till</th>
                                <th>Datumtyp</th>
                                <th>Källa</th>
                                <th>Dokument</th>
                                <th>Konfidens</th>
                                <th />
                              </tr>
                            </thead>
                            <tbody>
                              <tr>
                                <td style={{ borderBottom: "none" }}>
                                  <select
                                    style={thickControlStyle}
                                    value={dropdownValue}
                                    onChange={(e) => {
                                      const nextVal = e.target.value;
                                      setDraft({
                                        ...draft,
                                        handelser: draft.handelser.map((x) =>
                                          x.id === ev.id
                                            ? {
                                                ...x,
                                                typ:
                                                  nextVal === "Övrigt"
                                                    ? customTextValue.trim() || "Övrigt"
                                                    : nextVal,
                                                egenTyp:
                                                  nextVal === "Övrigt" ? customTextValue : "",
                                              }
                                            : x
                                        ),
                                      });
                                    }}
                                  >
                                    {PRESET_EVENT_TYPES.map((t) => (
                                      <option key={t} value={t}>
                                        {t}
                                      </option>
                                    ))}
                                    <option value="Övrigt">Övrigt</option>
                                  </select>
                                </td>
                                <td style={{ borderBottom: "none" }}>
                                  <input
                                    className="pa-mono"
                                    style={thickControlStyle}
                                    type="text"
                                    autoComplete="off"
                                    value={ev.franDatum ?? ev.datum ?? ""}
                                    placeholder="ÅÅÅÅ-MM-DD"
                                    onChange={(e) => {
                                      const nextFran = e.target.value;
                                      setDraft((prev) => {
                                        if (!prev) return prev;
                                        const nextHandelser = prev.handelser.map((x) =>
                                          x.id === ev.id
                                            ? {
                                                ...x,
                                                franDatum: nextFran,
                                                datum: nextFran,
                                              }
                                            : x
                                        );
                                        return {
                                          ...prev,
                                          handelser: nextHandelser,
                                          visningsnamn: buildTreeDisplayName({
                                            ...prev,
                                            handelser: nextHandelser,
                                          }),
                                        };
                                      });
                                    }}
                                  />
                                </td>
                                <td style={{ borderBottom: "none" }}>
                                  <input
                                    type="text"
                                    style={thickControlStyle}
                                    autoComplete="off"
                                    value={ev.tillDatum ?? ""}
                                    placeholder="ÅÅÅÅ-MM-DD"
                                    onChange={(e) =>
                                      setDraft({
                                        ...draft,
                                        handelser: draft.handelser.map((x) =>
                                          x.id === ev.id
                                            ? { ...x, tillDatum: e.target.value }
                                            : x
                                        ),
                                      })
                                    }
                                  />
                                </td>
                                <td style={{ borderBottom: "none" }}>
                                  <select
                                    style={thickControlStyle}
                                    value={ev.datumtyp}
                                    onChange={(e) =>
                                      setDraft({
                                        ...draft,
                                        handelser: draft.handelser.map((x) =>
                                          x.id === ev.id
                                            ? { ...x, datumtyp: e.target.value }
                                            : x
                                        ),
                                      })
                                    }
                                  >
                                    <option>Exakt</option>
                                    <option>Cirka</option>
                                    <option>Före</option>
                                    <option>Efter</option>
                                  </select>
                                </td>
                                <td style={{ borderBottom: "none" }}>
                                  <div
                                    style={{
                                      display: "flex",
                                      flexDirection: "column",
                                      gap: "6px",
                                    }}
                                  >
                                    <select
                                      style={thickControlStyle}
                                      value={sourceSelectVal}
                                      onChange={(e) => {
                                        const picked = e.target.value;
                                        setDraft({
                                          ...draft,
                                          handelser: draft.handelser.map((x) =>
                                            x.id === ev.id
                                              ? {
                                                  ...x,
                                                  kallaVal: picked,
                                                  kalla: picked === "__custom__" ? "" : picked,
                                                }
                                              : x
                                          ),
                                        });
                                      }}
                                    >
                                      <option value="">Ingen källa vald</option>
                                      {draft.kallor
                                        .slice(0, MAX_DROPDOWN_ITEMS)
                                        .map((k) => (
                                          <option key={k.id} value={k.namn}>
                                            {k.namn}
                                          </option>
                                        ))}
                                      <option value="__custom__">Skriv egen källa…</option>
                                    </select>
                                    {sourceSelectVal === "__custom__" && (
                                      <input
                                        style={thickControlStyle}
                                        type="text"
                                        autoComplete="off"
                                        value={ev.kalla}
                                        placeholder="Skriv källa..."
                                        onChange={(e) =>
                                          setDraft({
                                            ...draft,
                                            handelser: draft.handelser.map((x) =>
                                              x.id === ev.id
                                                ? { ...x, kalla: e.target.value }
                                                : x
                                            ),
                                          })
                                        }
                                      />
                                    )}
                                  </div>
                                </td>
                                <td style={{ borderBottom: "none" }}>
                                  {renderDocPicker(ev.dokument, (fileName, docObj) =>
                                    setDraft({
                                      ...draft,
                                      handelser: draft.handelser.map((x) =>
                                        x.id === ev.id
                                          ? { ...x, dokument: fileName, dokumentFil: docObj }
                                          : x
                                      ),
                                    })
                                  )}
                                </td>
                                <td style={{ borderBottom: "none" }}>
                                  <select
                                    style={thickControlStyle}
                                    value={ev.konfidens}
                                    onChange={(e) =>
                                      setDraft({
                                        ...draft,
                                        handelser: draft.handelser.map((x) =>
                                          x.id === ev.id
                                            ? { ...x, konfidens: e.target.value }
                                            : x
                                        ),
                                      })
                                    }
                                  >
                                    <option>Säker</option>
                                    <option>Trolig</option>
                                    <option>Möjlig</option>
                                  </select>
                                </td>
                                <td style={{ borderBottom: "none" }}>
                                  <button
                                    type="button"
                                    className="pa-btn-ghost"
                                    onClick={() =>
                                      setDraft({
                                        ...draft,
                                        handelser: draft.handelser.filter(
                                          (x) => x.id !== ev.id
                                        ),
                                      })
                                    }
                                  >
                                    ×
                                  </button>
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>

                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                            gap: "12px",
                            alignItems: "center",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              minWidth: 0,
                            }}
                          >
                            <span style={inlineFieldLabelStyle}>Ort / församling:</span>
                            <input
                              style={thickControlStyle}
                              type="text"
                              autoComplete="off"
                              value={ev.ort}
                              placeholder="Fritext för ort eller församling..."
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  handelser: draft.handelser.map((x) =>
                                    x.id === ev.id ? { ...x, ort: e.target.value } : x
                                  ),
                                })
                              }
                            />
                          </div>

                          <div
                            style={{
                              position: "relative",
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              minWidth: 0,
                            }}
                          >
                            <span style={inlineFieldLabelStyle}>Koppla person:</span>
                            <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
                              <input
                                style={thickControlStyle}
                                type="text"
                                autoComplete="off"
                                value={rawLinkQuery}
                                placeholder="Sök personakt eller SN-nummer..."
                                onFocus={() => setEvLinkOpenId(ev.id)}
                                onBlur={() => {
                                  setTimeout(() => {
                                    setEvLinkOpenId((curr) =>
                                      curr === ev.id ? null : curr
                                    );
                                  }, 150);
                                }}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEvLinkSearch((prev) => ({ ...prev, [ev.id]: val }));
                                  setEvLinkOpenId(ev.id);
                                  setDraft({
                                    ...draft,
                                    handelser: draft.handelser.map((x) =>
                                      x.id === ev.id
                                        ? {
                                            ...x,
                                            personKoppling: val,
                                            personKopplingId: val.trim()
                                              ? x.personKopplingId ?? null
                                              : null,
                                          }
                                        : x
                                    ),
                                  });
                                }}
                              />
                              {isLinkOpen && (
                                <div
                                  style={{
                                    position: "absolute",
                                    top: "38px",
                                    left: 0,
                                    right: 0,
                                    backgroundColor: "#ffffff",
                                    border: "1px solid #d1d5db",
                                    borderTop: "none",
                                    borderRadius: "0 0 6px 6px",
                                    boxShadow: "0 8px 20px rgba(0,0,0,0.12)",
                                    zIndex: 30,
                                    maxHeight: "240px",
                                    overflowY: "auto",
                                  }}
                                >
                                  {filteredLinkCandidates.length > 0 ? (
                                    filteredLinkCandidates.map((r) => {
                                      const lbl = getPersonLabel(r);
                                      const sn = cleanSnCode(r.personId, r.id);
                                      const fullLabel = `${lbl} (${sn})`;
                                      return (
                                        <button
                                          key={r.id}
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            setDraft({
                                              ...draft,
                                              handelser: draft.handelser.map((x) =>
                                                x.id === ev.id
                                                  ? {
                                                      ...x,
                                                      personKoppling: fullLabel,
                                                      personKopplingId: r.id,
                                                    }
                                                  : x
                                              ),
                                            });
                                            setEvLinkSearch((prev) => ({
                                              ...prev,
                                              [ev.id]: fullLabel,
                                            }));
                                            setEvLinkOpenId(null);
                                          }}
                                          style={{
                                            display: "flex",
                                            justifyContent: "space-between",
                                            alignItems: "center",
                                            width: "100%",
                                            padding: "7px 10px",
                                            border: "none",
                                            borderBottom: "1px solid #f3f4f6",
                                            backgroundColor: "#ffffff",
                                            textAlign: "left",
                                            cursor: "pointer",
                                            fontSize: "12px",
                                          }}
                                        >
                                          <span>{lbl}</span>
                                          <span className="pa-mono pa-muted">{sn}</span>
                                        </button>
                                      );
                                    })
                                  ) : (
                                    <div
                                      style={{
                                        padding: "8px 10px",
                                        fontSize: "12px",
                                        color: "#6b7280",
                                      }}
                                    >
                                      Ingen befintlig personakt matchar
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              minWidth: 0,
                            }}
                          >
                            <span style={inlineFieldLabelStyle}>Övrigt:</span>
                            <input
                              style={thickControlStyle}
                              type="text"
                              autoComplete="off"
                              value={ev.ovrigtInfo ?? ""}
                              placeholder="Extra info..."
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  handelser: draft.handelser.map((x) =>
                                    x.id === ev.id
                                      ? { ...x, ovrigtInfo: e.target.value }
                                      : x
                                  ),
                                })
                              }
                            />
                          </div>

                          {isOther && (
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "8px",
                                minWidth: 0,
                              }}
                            >
                              <span style={inlineFieldLabelStyle}>Egen typ:</span>
                              <input
                                style={thickControlStyle}
                                type="text"
                                autoComplete="off"
                                value={customTextValue}
                                placeholder="Ange egen händelsetyp..."
                                onChange={(e) => {
                                  const customVal = e.target.value;
                                  setDraft({
                                    ...draft,
                                    handelser: draft.handelser.map((x) =>
                                      x.id === ev.id
                                        ? {
                                            ...x,
                                            egenTyp: customVal,
                                            typ: customVal.trim() || "Övrigt",
                                          }
                                        : x
                                    ),
                                  });
                                }}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>

              <div className="pa-add-row" style={{ marginTop: "16px" }}>
                <button type="button" className="pa-btn" onClick={addEvent}>
                  + Lägg till livshändelse
                </button>
              </div>
            </section>

            <section className="pa-section">
              <div className="pa-section-head">
                <div className="pa-section-num">03</div>
                <h2 className="pa-section-title">Bostadshistorik</h2>
              </div>
              <p className="pa-section-desc">Adresser, gårdar och platser över tid.</p>

              <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
                {draft.bostader.map((b, idx) => (
                  <React.Fragment key={b.id}>
                    {idx > 0 && <hr style={itemDividerStyle} />}
                    <div
                      className="pa-res-card"
                      style={{ marginBottom: 0, padding: "12px 0" }}
                    >
                      <div className="pa-res-head">
                        <div className="pa-res-title">
                          BOSTAD {String(idx + 1).padStart(2, "0")} ·{" "}
                          {[b.franAr, b.tillAr].filter(Boolean).join("–") || "År saknas"}
                        </div>
                        <button
                          type="button"
                          className="pa-btn-ghost"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              bostader: draft.bostader.filter((x) => x.id !== b.id),
                            })
                          }
                        >
                          Ta bort bostad
                        </button>
                      </div>

                      <div style={cardGridStyle}>
                        <div style={fieldBoxStyle}>
                          <label style={cardLabelStyle}>Från år</label>
                          <input
                            className="pa-mono"
                            style={thickControlStyle}
                            type="text"
                            autoComplete="off"
                            value={b.franAr}
                            placeholder="ÅÅÅÅ"
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                bostader: draft.bostader.map((x) =>
                                  x.id === b.id ? { ...x, franAr: e.target.value } : x
                                ),
                              })
                            }
                          />
                        </div>
                        <div style={fieldBoxStyle}>
                          <label style={cardLabelStyle}>Till år</label>
                          <input
                            className="pa-mono"
                            style={thickControlStyle}
                            type="text"
                            autoComplete="off"
                            value={b.tillAr}
                            placeholder="ÅÅÅÅ"
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                bostader: draft.bostader.map((x) =>
                                  x.id === b.id ? { ...x, tillAr: e.target.value } : x
                                ),
                              })
                            }
                          />
                        </div>
                        <div style={fieldBoxStyle}>
                          <label style={cardLabelStyle}>Adress / gård / torp</label>
                          <input
                            style={thickControlStyle}
                            type="text"
                            autoComplete="off"
                            value={b.adress}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                bostader: draft.bostader.map((x) =>
                                  x.id === b.id ? { ...x, adress: e.target.value } : x
                                ),
                              })
                            }
                          />
                        </div>
                        <div style={fieldBoxStyle}>
                          <label style={cardLabelStyle}>Ort / by</label>
                          <input
                            style={thickControlStyle}
                            type="text"
                            autoComplete="off"
                            value={b.ort}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                bostader: draft.bostader.map((x) =>
                                  x.id === b.id ? { ...x, ort: e.target.value } : x
                                ),
                              })
                            }
                          />
                        </div>
                        <div style={fieldBoxStyle}>
                          <label style={cardLabelStyle}>Församling / socken</label>
                          <input
                            style={thickControlStyle}
                            type="text"
                            autoComplete="off"
                            value={b.forsamling}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                bostader: draft.bostader.map((x) =>
                                  x.id === b.id ? { ...x, forsamling: e.target.value } : x
                                ),
                              })
                            }
                          />
                        </div>
                        <div style={fieldBoxStyle}>
                          <label style={cardLabelStyle}>Län / landskap</label>
                          <input
                            style={thickControlStyle}
                            type="text"
                            autoComplete="off"
                            value={b.lan}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                bostader: draft.bostader.map((x) =>
                                  x.id === b.id ? { ...x, lan: e.target.value } : x
                                ),
                              })
                            }
                          />
                        </div>
                        <div style={fieldBoxStyle}>
                          <label style={cardLabelStyle}>Källa &amp; dokument</label>
                          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                            <input
                              style={{ ...thickControlStyle, flex: 1 }}
                              type="text"
                              autoComplete="off"
                              value={b.kalla}
                              placeholder="Källa"
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  bostader: draft.bostader.map((x) =>
                                    x.id === b.id ? { ...x, kalla: e.target.value } : x
                                  ),
                                })
                              }
                            />
                            {renderDocPicker(b.dokument, (fileName, docObj) =>
                              setDraft({
                                ...draft,
                                bostader: draft.bostader.map((x) =>
                                  x.id === b.id
                                    ? { ...x, dokument: fileName, dokumentFil: docObj }
                                    : x
                                ),
                              })
                            )}
                          </div>
                        </div>
                      </div>

                      <div
                        style={{
                          marginTop: "10px",
                          display: "flex",
                          flexWrap: "wrap",
                          gap: "8px",
                          alignItems: "center",
                        }}
                      >
                        {b.medboende.map((m, i) => (
                          <span key={`${b.id}-m-${i}`} className="pa-chip">
                            {m}
                          </span>
                        ))}
                        {editingResidentId === b.id ? (
                          <input
                            style={{ ...thickControlStyle, maxWidth: "180px" }}
                            type="text"
                            autoFocus
                            value={newResidentChip[b.id] ?? ""}
                            placeholder="Namn..."
                            onChange={(e) =>
                              setNewResidentChip({
                                ...newResidentChip,
                                [b.id]: e.target.value,
                              })
                            }
                            onBlur={() => commitResidentChip(b.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                commitResidentChip(b.id);
                              }
                            }}
                          />
                        ) : (
                          <button
                            type="button"
                            className="pa-btn"
                            style={{ height: "34px", fontSize: "12px" }}
                            onClick={() => setEditingResidentId(b.id)}
                          >
                            + Medboende
                          </button>
                        )}
                      </div>
                    </div>
                  </React.Fragment>
                ))}
              </div>

              <div className="pa-add-row" style={{ marginTop: "16px" }}>
                <button type="button" className="pa-btn" onClick={addResidence}>
                  + Lägg till bostad
                </button>
              </div>
            </section>

            <section className="pa-section">
              <div className="pa-section-head">
                <div className="pa-section-num">04</div>
                <h2 className="pa-section-title">Relationer</h2>
              </div>
              <p className="pa-section-desc">
                Föräldrar samt dotter och son i akten. Syskon hanteras via gemensamma föräldrar.
              </p>

              <div className="pa-table-wrap">
                <table className="pa-table">
                  <thead>
                    <tr>
                      <th>Roll</th>
                      <th colSpan={2}>Personakt (sök &amp; välj befintlig)</th>
                      <th>Typ</th>
                      <th>Källa &amp; dokument</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {draft.relationer.map((rel) => {
                      const isLegacyRole = !(ROLE_OPTIONS as readonly string[]).includes(
                        rel.roll
                      );
                      const candidates = records.filter((r) => r.id !== draft.id);
                      const rawQuery = relSearch[rel.id] ?? rel.person ?? "";
                      const q = rawQuery.trim().toLowerCase();
                      const filtered = (
                        q
                          ? candidates.filter((r) => {
                              const lbl = getPersonLabel(r).toLowerCase();
                              const sn = cleanSnCode(r.personId, r.id).toLowerCase();
                              return lbl.includes(q) || sn.includes(q);
                            })
                          : candidates
                      ).slice(0, MAX_DROPDOWN_ITEMS);
                      const isOpen = relOpenId === rel.id;

                      return (
                        <tr key={rel.id}>
                          <td>
                            <select
                              style={thickControlStyle}
                              value={rel.roll}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  relationer: draft.relationer.map((x) =>
                                    x.id === rel.id ? { ...x, roll: e.target.value } : x
                                  ),
                                })
                              }
                            >
                              {isLegacyRole && (
                                <option value={rel.roll}>{rel.roll}</option>
                              )}
                              {ROLE_OPTIONS.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td colSpan={2}>
                            <div style={{ position: "relative" }}>
                              <input
                                style={thickControlStyle}
                                type="text"
                                autoComplete="off"
                                value={rawQuery}
                                placeholder="Sök befintlig personakt..."
                                onFocus={() => setRelOpenId(rel.id)}
                                onBlur={() => {
                                  setTimeout(() => {
                                    setRelOpenId((curr) =>
                                      curr === rel.id ? null : curr
                                    );
                                  }, 150);
                                }}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setRelSearch((prev) => ({ ...prev, [rel.id]: val }));
                                  setRelOpenId(rel.id);
                                  if (!val.trim()) {
                                    setDraft({
                                      ...draft,
                                      relationer: draft.relationer.map((x) =>
                                        x.id === rel.id
                                          ? { ...x, person: "", kalla: "" }
                                          : x
                                      ),
                                    });
                                  }
                                }}
                              />
                              {isOpen && (
                                <div
                                  style={{
                                    position: "absolute",
                                    top: "38px",
                                    left: 0,
                                    right: 0,
                                    backgroundColor: "#ffffff",
                                    border: "1px solid #d1d5db",
                                    borderTop: "none",
                                    borderRadius: "0 0 6px 6px",
                                    boxShadow: "0 8px 20px rgba(0,0,0,0.12)",
                                    zIndex: 30,
                                    maxHeight: "240px",
                                    overflowY: "auto",
                                  }}
                                >
                                  {filtered.length > 0 ? (
                                    filtered.map((r) => {
                                      const lbl = getPersonLabel(r);
                                      const sn = cleanSnCode(r.personId, r.id);
                                      return (
                                        <button
                                          key={r.id}
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            handleLinkExistingPerson(rel.id, String(r.id));
                                            setRelSearch((prev) => ({
                                              ...prev,
                                              [rel.id]: `${lbl} (${sn})`,
                                            }));
                                            setRelOpenId(null);
                                          }}
                                          style={{
                                            display: "flex",
                                            justifyContent: "space-between",
                                            alignItems: "center",
                                            width: "100%",
                                            padding: "7px 10px",
                                            border: "none",
                                            borderBottom: "1px solid #f3f4f6",
                                            backgroundColor: "#ffffff",
                                            textAlign: "left",
                                            cursor: "pointer",
                                            fontSize: "12px",
                                          }}
                                        >
                                          <span>{lbl}</span>
                                          <span className="pa-mono pa-muted">{sn}</span>
                                        </button>
                                      );
                                    })
                                  ) : (
                                    <div
                                      style={{
                                        padding: "8px 10px",
                                        fontSize: "12px",
                                        color: "#6b7280",
                                      }}
                                    >
                                      Ingen befintlig personakt matchar
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                          <td>
                            <select
                              style={thickControlStyle}
                              value={rel.typ}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  relationer: draft.relationer.map((x) =>
                                    x.id === rel.id ? { ...x, typ: e.target.value } : x
                                  ),
                                })
                              }
                            >
                              <option>Biologisk</option>
                              <option>Adoptiv</option>
                              <option>Styv</option>
                              <option>Okänd</option>
                            </select>
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                              <input
                                style={{ ...thickControlStyle, flex: 1 }}
                                type="text"
                                autoComplete="off"
                                value={rel.kalla}
                                placeholder="Källa"
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    relationer: draft.relationer.map((x) =>
                                      x.id === rel.id ? { ...x, kalla: e.target.value } : x
                                    ),
                                  })
                                }
                              />
                              {renderDocPicker(rel.dokument, (fileName, docObj) =>
                                setDraft({
                                  ...draft,
                                  relationer: draft.relationer.map((x) =>
                                    x.id === rel.id
                                      ? { ...x, dokument: fileName, dokumentFil: docObj }
                                      : x
                                  ),
                                })
                              )}
                            </div>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="pa-btn-ghost"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  relationer: draft.relationer.filter((x) => x.id !== rel.id),
                                })
                              }
                            >
                              ×
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="pa-add-row">
                <button type="button" className="pa-btn" onClick={addRelationRow}>
                  + Lägg till relation
                </button>
              </div>
            </section>

            <section className="pa-section">
              <div className="pa-section-head">
                <div className="pa-section-num">05</div>
                <h2 className="pa-section-title">Källor &amp; belägg</h2>
              </div>
              <p className="pa-section-desc">
                Källtäckning i akten: {sourcePct}% ({sourcedCount} av {totalCheckItems} poster med källa/dokument).
              </p>

              <div style={cardGridStyle}>
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Källnamn</label>
                  <input
                    style={thickControlStyle}
                    type="text"
                    value={srcNamn}
                    placeholder="T.ex. Födelsebok 1924 / SCB"
                    onChange={(e) => setSrcNamn(e.target.value)}
                  />
                </div>
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Typ</label>
                  <select
                    style={thickControlStyle}
                    value={srcTyp}
                    onChange={(e) => setSrcTyp(e.target.value)}
                  >
                    {SOURCE_TYPE_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Arkiv / sidhänvisning</label>
                  <input
                    style={thickControlStyle}
                    type="text"
                    value={srcRef}
                    placeholder="T.ex. AI:12 s. 45 / GID 1234.56"
                    onChange={(e) => setSrcRef(e.target.value)}
                  />
                </div>
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Datum</label>
                  <input
                    className="pa-mono"
                    style={thickControlStyle}
                    type="text"
                    value={srcDatum}
                    onChange={(e) => setSrcDatum(e.target.value)}
                  />
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  gap: "8px",
                  marginTop: "10px",
                  flexWrap: "wrap",
                  alignItems: "center",
                }}
              >
                <input
                  ref={srcFileInputRef}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.txt"
                  style={{ display: "none" }}
                  onChange={(e) =>
                    handleFileSelected(e.target.files?.[0], (fileName, docObj) => {
                      setSrcFil(fileName);
                      setSrcFilData(docObj);
                    })
                  }
                />
                <button
                  type="button"
                  className="pa-btn"
                  onClick={() => srcFileInputRef.current?.click()}
                >
                  {srcFil ? `Fil: ${srcFil}` : "+ Bifoga dokument"}
                </button>
                <input
                  style={{ ...thickControlStyle, flex: 1, minWidth: "240px" }}
                  type="text"
                  value={srcCitat}
                  placeholder="Kort citat eller notering..."
                  onChange={(e) => setSrcCitat(e.target.value)}
                />
                <button
                  type="button"
                  className="pa-btn"
                  style={activeDarkBtnStyle}
                  onClick={addSource}
                >
                  + Lägg till källa
                </button>
              </div>

              {draft.kallor.length > 0 && (
                <ul className="pa-log" style={{ marginTop: "12px" }}>
                  {draft.kallor.map((k) => (
                    <li key={k.id}>
                      <b>{k.namn}</b> ({k.typ}) · {k.referens} · {k.atkomst}
                      {k.dokument && k.dokument !== "— ingen fil" ? ` · ${k.dokument}` : ""}
                      {k.citat ? ` · "${k.citat}"` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="pa-section">
              <div className="pa-section-head">
                <div className="pa-section-num">06</div>
                <h2 className="pa-section-title">DNA-uppgifter &amp; kluster</h2>
              </div>

              <div style={cardGridStyle}>
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Testtyp</label>
                  <select
                    style={thickControlStyle}
                    value={draft.testTyp}
                    onChange={(e) => setDraft({ ...draft, testTyp: e.target.value })}
                  >
                    <option>Autosomal (auDNA)</option>
                    <option>Y-DNA</option>
                    <option>mtDNA</option>
                  </select>
                </div>
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Kit / ID</label>
                  <input
                    className="pa-mono"
                    style={thickControlStyle}
                    type="text"
                    value={draft.kitId}
                    onChange={(e) => setDraft({ ...draft, kitId: e.target.value })}
                  />
                </div>
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Delade cM</label>
                  <input
                    className="pa-mono"
                    style={thickControlStyle}
                    type="text"
                    value={draft.totalCm || (draft.delatCm ? String(draft.delatCm) : "")}
                    onChange={(e) => {
                      const val = e.target.value;
                      const num = parseFloat(val.replace(",", "."));
                      setDraft({
                        ...draft,
                        totalCm: val,
                        delatCm: Number.isFinite(num) ? num : 0,
                      });
                    }}
                  />
                </div>
                <div style={fieldBoxStyle}>
                  <label style={cardLabelStyle}>Haplogrupp</label>
                  <input
                    className="pa-mono"
                    style={thickControlStyle}
                    type="text"
                    value={draft.haplogrupp}
                    onChange={(e) => setDraft({ ...draft, haplogrupp: e.target.value })}
                  />
                </div>
              </div>

              <div
                style={{
                  marginTop: "12px",
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "8px",
                  alignItems: "center",
                }}
              >
                {draft.klusterChips
                  .filter((chip) => !isUnreasonableText(chip))
                  .map((chip, i) => (
                    <span key={`${chip}-${i}`} className="pa-chip">
                      {chip}
                      <button
                        type="button"
                        style={{
                          marginLeft: "6px",
                          border: "none",
                          background: "transparent",
                          cursor: "pointer",
                        }}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            klusterChips: draft.klusterChips.filter((c) => c !== chip),
                          })
                        }
                      >
                        ×
                      </button>
                    </span>
                  ))}
                {editingCluster ? (
                  <input
                    style={{ ...thickControlStyle, maxWidth: "160px" }}
                    type="text"
                    autoFocus
                    value={newClusterChip}
                    placeholder="Kluster..."
                    onChange={(e) => setNewClusterChip(e.target.value)}
                    onBlur={commitClusterChip}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitClusterChip();
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="pa-btn"
                    style={{ height: "32px", fontSize: "11px" }}
                    onClick={() => setEditingCluster(true)}
                  >
                    + Kluster
                  </button>
                )}
              </div>

              <div style={{ marginTop: "12px" }}>
                <label style={cardLabelStyle}>DNA-anteckning</label>
                <textarea
                  style={thickTextareaStyle}
                  value={draft.dnaAnteckning}
                  onChange={(e) => setDraft({ ...draft, dnaAnteckning: e.target.value })}
                />
              </div>
            </section>

            <section className="pa-section">
              <div className="pa-section-head">
                <div className="pa-section-num">07</div>
                <h2 className="pa-section-title">Anteckningar &amp; todo</h2>
              </div>

              <div style={{ marginBottom: "14px" }}>
                <label style={cardLabelStyle}>Forskningsanteckningar</label>
                <textarea
                  style={thickTextareaStyle}
                  value={draft.forskningsanteckningar}
                  onChange={(e) =>
                    setDraft({ ...draft, forskningsanteckningar: e.target.value })
                  }
                />
              </div>

              <div style={{ display: "flex", gap: "8px", marginBottom: "10px" }}>
                <input
                  style={{ ...thickControlStyle, flex: 1 }}
                  type="text"
                  value={newTodoText}
                  placeholder="Ny todo / åtgärd..."
                  onChange={(e) => setNewTodoText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTodo();
                    }
                  }}
                />
                <button type="button" className="pa-btn" onClick={addTodo}>
                  + Lägg till
                </button>
              </div>

              {(draft.todos ?? []).length > 0 && (
                <ul className="pa-log">
                  {(draft.todos ?? []).map((t) => (
                    <li
                      key={t.id}
                      style={{ display: "flex", alignItems: "center", gap: "8px" }}
                    >
                      <input
                        type="checkbox"
                        checked={t.done}
                        onChange={() =>
                          updateDraftTodos(
                            (draft.todos ?? []).map((x) =>
                              x.id === t.id ? { ...x, done: !x.done } : x
                            )
                          )
                        }
                      />
                      <span
                        style={{
                          textDecoration: t.done ? "line-through" : "none",
                          flex: 1,
                        }}
                      >
                        {t.text}
                      </span>
                      <button
                        type="button"
                        className="pa-btn-ghost"
                        onClick={() =>
                          updateDraftTodos((draft.todos ?? []).filter((x) => x.id !== t.id))
                        }
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="pa-section">
              <div className="pa-section-head">
                <div className="pa-section-num">08</div>
                <h2 className="pa-section-title">Ändringslogg</h2>
              </div>

              <details className="pa-log-dropdown">
                <summary
                  style={{
                    cursor: "pointer",
                    fontSize: "13px",
                    fontWeight: 600,
                    marginBottom: "8px",
                  }}
                >
                  Visa / dölj ändringslogg ({draft.logg.length})
                </summary>
                <ul className="pa-log">
                  {draft.logg.map((entry) => (
                    <li key={entry.id}>
                      <span className="pa-mono pa-muted">{entry.tid}</span> ·{" "}
                      <b>{entry.aktor}</b> ·{" "}
                      <span style={{ fontWeight: entry.fet ? 600 : 400 }}>{entry.text}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </section>

            <div
              className="pa-no-print"
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                padding: "14px 0 28px",
                flexWrap: "wrap",
              }}
            >
              <span className="pa-mono pa-muted" style={{ fontSize: "12px" }}>
                {saving
                  ? "Sparar..."
                  : hasPendingSave
                  ? "Osparade ändringar..."
                  : statusMsg}
              </span>
              <div style={{ display: "flex", gap: "8px" }}>
                <button type="button" className="pa-btn" onClick={handleCancel}>
                  Återställ
                </button>
                <button
                  type="button"
                  className="pa-btn"
                  style={activeDarkBtnStyle}
                  onClick={() => void handleSave()}
                >
                  Spara personakt
                </button>
              </div>
            </div>
          </div>
        )
      )}
    </>
  );
}
