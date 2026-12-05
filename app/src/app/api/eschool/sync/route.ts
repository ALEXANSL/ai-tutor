import { NextResponse } from "next/server";
import { z } from "zod";
import { schoolPacketSchema } from "@/lib/eschool";
import { importSchoolPacket } from "@/server/eschool/service";
import { recordSchoolDeviceSync, schoolDeviceByToken } from "@/server/eschool/autoSync";

/** D-157: the Chrome helper posts the diary packet here once a day, signed with its
 * device token (Authorization: Bearer …). No parent session and no diary password. */
export const maxDuration = 120;
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const owner = token ? await schoolDeviceByToken(token) : null;
  if (!owner) return NextResponse.json({ error: "unpaired" }, { status: 401 });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 1_900_000) return NextResponse.json({ error: "too_large" }, { status: 413 });
  let packet;
  try { packet = schoolPacketSchema.parse(await request.json()); }
  catch (error) {
    const message = error instanceof z.ZodError ? "Формат пакета не розпізнано. Онови помічник." : "Не вдалося прочитати пакет.";
    await recordSchoolDeviceSync(owner.familyId, owner.id, owner.device, { error: message }).catch(() => undefined);
    return NextResponse.json({ error: message }, { status: 400 });
  }
  try {
    const result = await importSchoolPacket(owner.familyId, owner.childId, packet);
    await recordSchoolDeviceSync(owner.familyId, owner.id, owner.device, { count: result.count });
    // D-157: new diary topics feed the automatic lesson preparation (when the parent turned it on).
    const { planAutoPrep } = await import("@/server/studio/auto-prep");
    await planAutoPrep(owner.familyId, owner.childId).catch(error => console.error(`auto prep after sync failed: ${(error as Error).message}`));
    return NextResponse.json({ ok: true, count: result.count, repeated: result.repeated });
  } catch (error) {
    const message = error instanceof Error && error.message.length < 300 && !/secret|supabase|postgres/i.test(error.message) ? error.message : "Імпорт не вдався.";
    await recordSchoolDeviceSync(owner.familyId, owner.id, owner.device, { error: message }).catch(() => undefined);
    return NextResponse.json({ error: message }, { status: 409 });
  }
}
