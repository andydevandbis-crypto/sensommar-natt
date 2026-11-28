export function formatRelationSv(relationSv?: string, relationEn?: string): string {
  const raw = (relationEn || relationSv || "").trim();
  if (!raw) return "—";

  const norm = raw
    .replace(/[–—−-]/g, " - ")
    .replace(/\s+/g, " ")
    .toLowerCase();

  if (norm.includes("1st cousin once removed") && norm.includes("2nd cousin once removed")) {
    return "Syssling/kusinbarn – brylling (1 gen. bort)";
  }
  if (norm.includes("1st cousin once removed") && norm.includes("2nd cousin twice removed")) {
    return "Syssling/kusinbarn – brylling (2 gen. bort)";
  }
  if (norm.includes("1st cousin once removed") && norm.includes("2nd cousin")) {
    return "Syssling/kusinbarn – brylling";
  }

  return (relationSv && relationSv.trim() && !relationSv.includes("Ã") && !relationSv.includes("â") ? relationSv.trim() : raw)
    .replace(/1st cousin once removed/gi, "Syssling/kusinbarn (1 gen. bort)")
    .replace(/1st cousin twice removed/gi, "Syssling/kusinbarn (2 gen. bort)")
    .replace(/2nd cousin once removed/gi, "Brylling (1 gen. bort)")
    .replace(/2nd cousin twice removed/gi, "Brylling (2 gen. bort)")
    .replace(/3rd cousin once removed/gi, "Nästkusin (1 gen. bort)")
    .replace(/1st cousin/gi, "Kusin")
    .replace(/2nd cousin/gi, "Brylling")
    .replace(/3rd cousin/gi, "Nästkusin")
    .replace(/4th cousin/gi, "Fyrmänning")
    .replace(/5th cousin/gi, "Femmänning");
}
