import OverviewClient from "./OverviewClient";
import { loadOverview } from "@/lib/data";

// Data hämtas på servern vid varje request så sidan renderas komplett (inget hopp efter hydrering).
export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const initial = await loadOverview();
  return <OverviewClient initial={initial} />;
}
