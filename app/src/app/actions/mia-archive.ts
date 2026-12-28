"use server";

import { z } from "zod";
import { requireParentAccess } from "@/server/auth/guards";
import { forFamily } from "@/server/db/family-scope";

const type = "jarvis.voice_turn";
const exchange = z.strictObject({
  chat: z.boolean().optional(), session: z.uuid(), question: z.string().trim().min(1).max(8000),
  answer: z.string().trim().min(1).max(9000),
});
export type Exchange = z.infer<typeof exchange>;

/** `false`: the PIN mode on a child's device keeps no archive, the talk itself goes on. */
export async function rememberVoice(input: Exchange): Promise<boolean> {
  const { familyId, ctx, via } = await requireParentAccess();
  if (via !== "account") return false;
  const turn = exchange.parse(input);
  const { error } = await forFamily(familyId).insert("jobs", {
    id: crypto.randomUUID(), status: "done", type, payload: { ...turn, owner: ctx.appUserId },
  });
  if (error) throw new Error("Не вдалося записати діалог.");
  return true;
}

export async function readVoice(offset = 0) {
  const { familyId, ctx, via } = await requireParentAccess();
  if (via !== "account") throw new Error("Лише для батьківського акаунта.");
  const start = z.int().nonnegative().max(1000000).parse(offset);
  const { data, error } = await forFamily(familyId).select("jobs", "id,created_at,payload")
    .eq("type", type).eq("payload->>owner", ctx.appUserId)
    .order("created_at", { ascending: false }).order("id", { ascending: false })
    .range(start, start + 24);
  if (error) throw new Error("Архів тимчасово недоступний.");
  const rows = z.array(z.object({
    id: z.uuid(), created_at: z.string(),
    payload: exchange.extend({ owner: z.literal(ctx.appUserId) }),
  })).parse(data ?? []);
  return rows.map(row => ({
    id: String(row.id), at: String(row.created_at),
    ...exchange.parse({ chat: row.payload.chat, session: row.payload.session, question: row.payload.question, answer: row.payload.answer }),
  }));
}
