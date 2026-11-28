import MapClient from "./MapClient";
import { loadMap, loadPersonakter, loadTree } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function MapPage() {
  const [mapRes, akterRes, treeRes] = await Promise.all([loadMap(), loadPersonakter(), loadTree()]);
  const combinedError = mapRes.error || akterRes.error || treeRes.error || null;

  return (
    <MapClient
      initialStories={mapRes.stories}
      places={mapRes.places}
      projectName={mapRes.projectName || treeRes.projectName}
      initialError={combinedError}
      records={akterRes.records}
      scenarios={treeRes.scenarios}
    />
  );
}
