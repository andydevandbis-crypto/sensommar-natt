import PersonsClient from "./PersonsClient";
import { loadPersonakter } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function PersonsPage() {
  const { records, error } = await loadPersonakter();
  return <PersonsClient initialRecords={records} initialError={error} />;
}
