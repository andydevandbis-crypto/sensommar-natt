import "server-only";
import { revalidateTag } from "next/cache";

export type DataCacheTag =
  | "potatiskord"
  | "potatiskord-project"
  | "potatiskord-overview"
  | "potatiskord-tree"
  | "potatiskord-map"
  | "potatiskord-clusters"
  | "potatiskord-personakter";

/** Ogiltigförklarar all cachad Potatiskord-data eller en specifik cache-tagg. */
export function revalidatePotatiskordData(tag: DataCacheTag = "potatiskord"): void {
  revalidateTag(tag);
}
