"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MAX_REMARK, orderSchema, type DevAgent, type DevOrder } from "@/lib/jarvis-dev";
import { requireParentAccess } from "@/server/auth/guards";
import { closeOrder, createOrder, listOrders, refreshOrder, releaseOrder, remarkOrder, saveAuto, startOrder, startPlanTask } from "@/server/jarvis/dev";
import { connected } from "@/server/jarvis/dev-agents";

export type DevResult = { status: "ok"; order?: DevOrder } | { status: "error"; message: string };
const failed = (e: unknown): DevResult => ({ status: "error", message: e instanceof Error && /\p{Script=Cyrillic}/u.test(e.message) ? e.message : "Не вдалося. Онови сторінку й перевір стан." });
const done = (order?: DevOrder): DevResult => { revalidatePath("/parent"); revalidatePath("/parent/jarvis/dev"); return { status: "ok", order }; };

/** Saves the order and, when this AI is connected, starts it. Runs within the parent's subscription, no API bill. */
export async function orderDevAction(raw: { id: string; agent: DevAgent; text: string }): Promise<DevResult> {
  const { familyId } = await requireParentAccess();
  const input = orderSchema.safeParse(raw);
  if (!input.success) return { status: "error", message: input.error.issues[0]?.message ?? "Перевір, що введено." };
  try {
    const order = await createOrder(familyId, input.data);
    return done(connected()[order.agent] ? await startOrder(familyId, order.id) : order);
  } catch (e) { return failed(e); }
}

const stepSchema = z.discriminatedUnion("kind", [
  /** `sure`: the parent has looked and the AI is not working on it. */
  z.strictObject({ kind: z.literal("start"), sure: z.boolean().optional() }),
  z.strictObject({ kind: z.literal("remark"), text: z.string().trim().min(3).max(MAX_REMARK) }),
  z.strictObject({ kind: z.literal("release") }),
  z.strictObject({ kind: z.literal("close") }),
]);
export async function devStepAction(id: string, raw: z.infer<typeof stepSchema>): Promise<DevResult> {
  const { familyId } = await requireParentAccess();
  const step = stepSchema.safeParse(raw);
  if (!z.uuid().safeParse(id).success || !step.success) return { status: "error", message: "Перевір, що введено." };
  const s = step.data;
  try {
    return done(s.kind === "start" ? await startOrder(familyId, id, s.sure) : s.kind === "remark" ? await remarkOrder(familyId, id, s.text)
      : s.kind === "release" ? await releaseOrder(familyId, id) : await closeOrder(familyId, id));
  } catch (e) { return failed(e); }
}

const seenSchema = z.strictObject({ plan: z.iso.datetime(), task: z.string().min(1).max(20), version: z.int().nonnegative() });
export async function startPlanTaskAction(roomId: string, seen: z.infer<typeof seenSchema>, sure = false): Promise<DevResult> {
  const { familyId } = await requireParentAccess();
  const at = seenSchema.safeParse(seen);
  if (!z.uuid().safeParse(roomId).success || !at.success || typeof sure !== "boolean") return { status: "error", message: "Перевір, що введено." };
  try { return done(await startPlanTask(familyId, roomId, at.data, "parent", sure)); } catch (e) { return failed(e); }
}

export async function refreshDevAction(): Promise<DevResult> {
  const { familyId } = await requireParentAccess();
  try {
    const all = await Promise.allSettled((await listOrders(familyId)).slice(0, 10).map(o => refreshOrder(familyId, o)));
    return all.some(r => r.status === "rejected") ? { status: "error", message: "GitHub відповів не про всі завдання. Спробуй ще раз за хвилину." } : done();
  } catch (e) { return failed(e); }
}

export async function autoDevAction(on: boolean): Promise<DevResult> {
  const { familyId } = await requireParentAccess();
  if (typeof on !== "boolean") return { status: "error", message: "Перевір, що введено." };
  try { await saveAuto(familyId, on); return done(); } catch (e) { return failed(e); }
}
