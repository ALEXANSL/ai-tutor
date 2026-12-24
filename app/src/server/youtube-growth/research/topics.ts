import "server-only";
import { topicCardSchema, type ChangeTopicInput, type Kind, type Research, type TopicCard, type TopicStatus } from "@/lib/youtube-growth/contracts";
import { forFamily } from "@/server/db/family-scope";
import type { Actor } from "../auth/flow";
import { GrowthAuthError } from "../auth/google";

/**
 * Ideas for lessons (YT-10, YT-11). One `jobs` row per card, already done, so no worker ever runs it.
 * Nothing here opens the address, asks a model or starts a lesson.
 */
const rowType = (kind: Kind) => `youtube.growth.topic.${kind}`;
const failed = (error: { code?: string } | null) => { if (error) { console.error(`growth topics: ${error.code ?? "unknown"}`); throw new GrowthAuthError("storage_unavailable"); } };
const toCard = (row: { id: string; payload: unknown }, kind: Kind) => topicCardSchema.safeParse({ ...(row.payload as object), id: row.id, kind }).data ?? null;

export async function listTopics(familyId: string, kind: Kind): Promise<TopicCard[]> {
  const { data, error } = await forFamily(familyId).select("jobs", "id,payload").eq("type", rowType(kind)).order("created_at", { ascending: false }).limit(200).returns<{ id: string; payload: unknown }[]>();
  failed(error);
  return (data ?? []).flatMap(r => toCard(r, kind) ?? []);
}
async function read(familyId: string, kind: Kind, id: string): Promise<TopicCard> {
  const { data, error } = await forFamily(familyId).select("jobs", "id,payload").eq("id", id).eq("type", rowType(kind)).maybeSingle<{ id: string; payload: unknown }>();
  failed(error);
  const card = data && toCard(data, kind);
  if (!card) throw new GrowthAuthError("not_found");
  return card;
}
const step = (actor: Actor, status: TopicStatus) => ({ at: new Date().toISOString(), by: actor.userId, status });
const pack = ({ status, research, topic, reason, dueAt, version, steps }: Omit<TopicCard, "id" | "kind">) => ({ status, research, topic, reason, dueAt, version, steps });

/** The key is the card's id, so a request sent twice makes one card. */
export async function createTopic(actor: Actor, kind: Kind, input: { key: string; research: Research }): Promise<TopicCard> {
  const payload = pack({ status: "note", research: input.research, topic: null, reason: null, dueAt: null, version: 1, steps: [step(actor, "note")] });
  const { error } = await forFamily(actor.familyId).insert("jobs", { id: input.key, type: rowType(kind), status: "done", payload });
  if (error && error.code !== "23505") failed(error);
  return read(actor.familyId, kind, input.key);
}

export async function changeTopic(actor: Actor, kind: Kind, id: string, input: ChangeTopicInput): Promise<TopicCard> {
  const card = await read(actor.familyId, kind, id), closed = card.status === "deferred" || card.status === "rejected";
  if (card.version !== input.version) throw new GrowthAuthError("version_conflict");
  if ((input.to === "open") !== closed) throw new GrowthAuthError("wrong_step");
  const open: TopicStatus = card.topic ? "draft" : "note";
  const next = { ...card, reason: null as string | null, dueAt: null as string | null };
  switch (input.to) {
    case "note": Object.assign(next, { research: input.research, status: open }); break;
    case "draft": Object.assign(next, { topic: input.topic, status: "draft" }); break;
    case "open": next.status = open; break;
    case "deferred": if (input.dueAt <= new Date().toISOString().slice(0, 10)) throw new GrowthAuthError("invalid_data"); Object.assign(next, { status: "deferred", reason: input.reason, dueAt: input.dueAt }); break;
    case "rejected": Object.assign(next, { status: "rejected", reason: input.reason }); break;
  }
  const payload = pack({ ...next, version: card.version + 1, steps: [...card.steps, step(actor, next.status)].slice(-50) });
  const { data, error } = await forFamily(actor.familyId).update("jobs", { payload }).eq("id", id).eq("type", rowType(kind)).eq("payload->>version", String(card.version)).select("id").returns<{ id: string }[]>();
  failed(error);
  if (!data?.length) throw new GrowthAuthError("version_conflict");
  return read(actor.familyId, kind, id);
}
