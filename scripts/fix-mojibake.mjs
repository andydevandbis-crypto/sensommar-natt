// Lagar trasiga tecken (UTF-8-text som tolkats som Windows-1252, en eller flera ganger),
// t.ex. "Sp" + "A" + "" + "A" + "r" -> "Spar" med riktigt a med ring. Fixar alla lager och ror inte korrekt text.
//
//   node scripts/fix-mojibake.mjs                 provkorning pa src/ (andrar inget)
//   node scripts/fix-mojibake.mjs --apply         fixar filerna (originalen sparas i _backup_mojibake/)
//   node scripts/fix-mojibake.mjs --db            provkorning pa databasen (Supabase)
//   node scripts/fix-mojibake.mjs --db --apply    fixar databasen
//   node scripts/fix-mojibake.mjs <sokvag> ...    valfria mappar/filer i stallet for src/
import { readFile, writeFile, readdir, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const CP1252 = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84], [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87],
  [0x02c6, 0x88], [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c], [0x017d, 0x8e], [0x2018, 0x91],
  [0x2019, 0x92], [0x201c, 0x93], [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97], [0x02dc, 0x98],
  [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b], [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
]);

/** Tecken -> originalbyte (eller -1 om tecknet inte kan vara en felkodad byte). */
function toByte(code) {
  if (code < 0x80) return code;
  if (code <= 0xff) return code; // Latin-1 (inkl. kontrolltecken 0x80-0x9F som t.ex. U+009D)
  return CP1252.get(code) ?? -1;
}

/** Ar det rimligt att ett riktigt tecken hamnar har? Stoppar falska traffar (kyrilliska, hebreiska m.m.). */
function plausible(cp) {
  if (cp >= 0x80 && cp <= 0x36f) return true; // Latin-1, Latin Ext, kombinerande accenter
  if (cp >= 0x2000 && cp <= 0x2bff) return true; // skiljetecken, symboler, pilar, \u2713 osv.
  if (cp === 0xfe0f || cp === 0xfeff) return true;
  if (cp >= 0x1f000 && cp <= 0x1faff) return true; // emoji
  return false;
}

/** Ett varv: byter ut varje giltig UTF-8-sekvens som tolkats som enskilda tecken. */
function decodeOnce(str) {
  const chars = Array.from(str);
  let out = "";
  let changed = false;
  for (let i = 0; i < chars.length; i++) {
    const b0 = toByte(chars[i].codePointAt(0));
    const need = b0 >= 0xc2 && b0 <= 0xdf ? 1 : b0 >= 0xe0 && b0 <= 0xef ? 2 : b0 >= 0xf0 && b0 <= 0xf4 ? 3 : 0;
    if (need > 0 && i + need < chars.length + 0) {
      const bytes = [b0];
      let ok = true;
      for (let k = 1; k <= need; k++) {
        const b = i + k < chars.length ? toByte(chars[i + k].codePointAt(0)) : -1;
        if (b < 0x80 || b > 0xbf) { ok = false; break; }
        bytes.push(b);
      }
      if (ok) {
        try {
          const dec = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));
          if (Array.from(dec).length === 1 && plausible(dec.codePointAt(0))) {
            out += dec;
            i += need;
            changed = true;
            continue;
          }
        } catch { /* ogiltig sekvens: l\u00e4mna som den \u00e4r */ }
      }
    }
    out += chars[i];
  }
  return { text: out, changed };
}

/** Fixar alla lager (max 6 varv). Korrekt text lamnas orord. */
export function fixText(str) {
  let cur = str;
  for (let n = 0; n < 6; n++) {
    const { text, changed } = decodeOnce(cur);
    if (!changed) break;
    cur = text;
  }
  return cur;
}

/** Gar igenom JSON-varden (objekt/arrayer/strangar) och fixar alla strangar. */
export function fixDeep(value) {
  if (typeof value === "string") return fixText(value);
  if (Array.isArray(value)) return value.map(fixDeep);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [fixText(k), fixDeep(v)]));
  return value;
}

const EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".css", ".json", ".md", ".sql", ".txt"]);
const SKIP = new Set(["node_modules", ".next", ".git", "_backup_mojibake", "mocup"]);

async function listFiles(target, out = []) {
  const s = await stat(target);
  if (s.isFile()) { out.push(target); return out; }
  for (const e of await readdir(target, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const full = path.join(target, e.name);
    if (e.isDirectory()) await listFiles(full, out);
    else if (EXT.has(path.extname(e.name).toLowerCase())) out.push(full);
  }
  return out;
}

function sampleDiffs(before, after, max = 3) {
  const a = before.split("\n"), b = after.split("\n"), res = [];
  for (let i = 0; i < a.length && res.length < max; i++) {
    if (a[i] !== b[i]) res.push(`    rad ${i + 1}: ${a[i].trim().slice(0, 70)}\n        ->  ${b[i].trim().slice(0, 70)}`);
  }
  return res;
}

async function runFiles(targets, apply) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupRoot = path.join(process.cwd(), "_backup_mojibake", stamp);
  let changedFiles = 0, changedLines = 0;
  for (const t of targets) {
    for (const file of await listFiles(t)) {
      const raw = await readFile(file);
      const hasBom = raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf;
      const before = raw.toString("utf8").replace(/^\uFEFF/, "");
      const after = fixText(before);
      if (after === before && !hasBom) continue;
      const lines = before.split("\n").filter((l, i) => l !== after.split("\n")[i]).length;
      changedFiles++; changedLines += lines;
      console.log(`${apply ? "FIXAR " : "SKULLE FIXA "}${path.relative(process.cwd(), file)}  (${lines} rader${hasBom ? ", tar bort BOM" : ""})`);
      for (const s of sampleDiffs(before, after)) console.log(s);
      if (apply) {
        const dest = path.join(backupRoot, path.relative(process.cwd(), file)) + ".bak"; // .bak: kompileras inte av Next/tsc
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(dest, raw);
        await writeFile(file, after, "utf8");
      }
    }
  }
  console.log(`\n${changedFiles === 0 ? "Inga trasiga tecken hittades." : `${apply ? "Fixade" : "Hittade"} ${changedLines} rader i ${changedFiles} filer.`}`);
  if (apply && changedFiles) console.log(`Originalen finns kvar i ${path.relative(process.cwd(), backupRoot)}`);
  if (!apply && changedFiles) console.log("Inget \u00e4ndrades. K\u00f6r igen med --apply f\u00f6r att fixa.");
}

const TABLES = [
  ["potatiskord_personakter", "id"], ["potatiskord_scenarios", "id"], ["potatiskord_map_stories", "id"],
  ["potatiskord_cluster_state", "id"], ["potatiskord_places", "key"], ["potatiskord_project", "id"],
  ["potatiskord_clusters", "id"], ["potatiskord_persons", "id"], ["potatiskord_todos", "id"], ["potatiskord_activity", "id"],
];

async function runDb(apply) {
  const { createClient } = await import("@supabase/supabase-js");
  let env = { ...process.env };
  try {
    const txt = await readFile(path.join(process.cwd(), ".env.local"), "utf8");
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) env[m[1]] ??= m[2].replace(/^["']|["']$/g, "");
    }
  } catch { /* anv\u00e4nd process.env */ }
  const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
  const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY saknas. K\u00f6r fr\u00e5n projektmappen."); process.exit(1); }
  const sb = createClient(url, key, { auth: { persistSession: false } });

  let total = 0;
  for (const [table, pk] of TABLES) {
    const { data, error } = await sb.from(table).select("*");
    if (error) { console.log(`${table}: hoppar \u00f6ver (${error.message})`); continue; }
    let n = 0;
    for (const row of data ?? []) {
      const patch = {};
      for (const [col, val] of Object.entries(row)) {
        if (col === pk || col === "updated_at") continue;
        const fixed = fixDeep(val);
        if (JSON.stringify(fixed) !== JSON.stringify(val)) patch[col] = fixed;
      }
      if (Object.keys(patch).length === 0) continue;
      n++;
      const cols = Object.keys(patch).join(", ");
      if (!apply) { console.log(`  ${table} ${pk}=${row[pk]}: skulle fixa kolumn(er) ${cols}`); continue; }
      const { data: upd, error: upErr } = await sb.from(table).update(patch).eq(pk, row[pk]).select(pk);
      if (upErr) console.log(`  FEL ${table} ${pk}=${row[pk]}: ${upErr.message}`);
      else if (!upd || upd.length === 0) console.log(`  INGET ANDRADES ${table} ${pk}=${row[pk]}: saknar skrivratt (RLS tillater bara SELECT?). Se SQL-forslag i svaret.`);
      else console.log(`  fixade ${table} ${pk}=${row[pk]} (${cols})`);
    }
    console.log(`${table}: ${n} rader ${apply ? "behandlade" : "med trasiga tecken"}`);
    total += n;
  }
  console.log(`\n${total === 0 ? "Inga trasiga tecken i databasen." : apply ? "Klart." : "Inget \u00e4ndrades. K\u00f6r igen med --apply f\u00f6r att fixa."}`);
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  if (args.includes("--db")) return runDb(apply);
  const targets = args.filter((a) => !a.startsWith("--"));
  await runFiles(targets.length ? targets : ["src"], apply);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error("Ov\u00e4ntat fel:", e.message); process.exit(1); });
}
