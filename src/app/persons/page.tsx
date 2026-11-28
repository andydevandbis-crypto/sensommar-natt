import PersonsClient from "./PersonsClient";
import { loadPersonakter } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function PersonsPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const sp = await searchParams;
  const { records, error } = await loadPersonakter();
  return (
    <PersonsClient
      initialRecords={records}
      initialError={error}
      initialId={sp?.id ?? null}
    />
  );
}