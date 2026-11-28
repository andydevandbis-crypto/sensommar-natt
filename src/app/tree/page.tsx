import TreeClient from "./TreeClient";
import { loadTree } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function TreePage() {
  const { scenarios, projectName, error } = await loadTree();
  return <TreeClient initialScenarios={scenarios} projectName={projectName} initialError={error} />;
}
