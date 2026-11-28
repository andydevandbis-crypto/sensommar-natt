import MapClient from "./MapClient";
import { loadMap } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function MapPage() {
  const { stories, places, projectName, error } = await loadMap();
  return <MapClient initialStories={stories} places={places} projectName={projectName} initialError={error} />;
}
