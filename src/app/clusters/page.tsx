import ClustersClient from "./ClustersClient";
import { loadClusters } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function ClustersPage() {
  const initial = await loadClusters();
  return <ClustersClient initial={initial} />;
}
