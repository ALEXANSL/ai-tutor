import Link from "next/link";
import { DevOrders, type ShownOrder } from "@/components/parent/jarvis/DevOrders";
import { canRemind, stateNow } from "@/lib/jarvis-dev";
import { requireParentAccess } from "@/server/auth/guards";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { listOrders, readAuto } from "@/server/jarvis/dev";
import { connected } from "@/server/jarvis/dev-agents";
import { PageTitle } from "../../ui";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const shown = (orders: Awaited<ReturnType<typeof listOrders>>, now = Date.now()): ShownOrder[] => orders.map(o => ({ ...o, now: stateNow(o, now), quiet: canRemind(o, now), fresh: o.state === "merged" && now - Date.parse(o.updatedAt) < 7 * 86_400_000 }));

/** JARVIS: development ordered, followed and released from the cabinet. */
export default async function DevPage() {
  const { familyId } = await requireParentAccess();
  const [orders, auto, timeZone] = await Promise.all([
    listOrders(familyId).then(list => shown(list)).catch(() => null), readAuto(familyId).catch(() => null), getFamilyTimezone(forFamily(familyId)),
  ]);
  return <>
    <PageTitle action={<Link href="/parent#jarvis" className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">← До огляду</Link>}>Розробка</PageTitle>
    <DevOrders orders={orders} coders={connected()} auto={auto} timeZone={timeZone} />
  </>;
}
