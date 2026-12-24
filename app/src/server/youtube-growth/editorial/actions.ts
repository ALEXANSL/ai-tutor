import "server-only";
import { randomUUID } from "node:crypto";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { actionSchema, planSchema, variantContentSchema, type Action, type ActionStatus, type AddVariantInput, type ChangeActionInput, type Channel, type Kind, type Plan, type VariantContent } from "@/lib/youtube-growth/contracts";
import { mayEdit, mayGo } from "@/lib/youtube-growth/decisions";
import { publicTextProblem } from "@/lib/youtube-public-text";
import { forFamily } from "@/server/db/family-scope";
import { getYouTubeSettings } from "@/server/youtube/settings";
import type { Actor } from "../auth/flow";
import { GrowthAuthError } from "../auth/google";
import { recentCatalog } from "../catalog/known";
import { assertOnChannel } from "../catalog/links";

interface Row { id: string; video_id: string; status: ActionStatus; plan: Plan; reason: string | null; due_at: string | null; chosen_variant_id: string | null; evidence: Action["evidence"]; result: Action["result"]; version: number; updated_at: string }
interface VariantRow { id: string; action_id: string; slot: number; version: number; field: VariantContent["field"]; content: object; created_at: string }
const COLUMNS = "id,video_id,status,plan,reason,due_at,chosen_variant_id,evidence,result,version,updated_at", VARIANT = "id,action_id,slot,version,field,content,created_at";
const failed = (error: { code?: string } | null) => { if (error) { console.error(`growth decisions: ${error.code ?? "unknown"}`); throw new GrowthAuthError("storage_unavailable"); } };

/** Decisions need no analytics key, only the channel the family publishes to. */
export async function channelOf(familyId: string, kind: Kind): Promise<Channel> {
  if (!GROWTH_FLAGS.editorial) throw new GrowthAuthError("feature_off");
  const settings = await getYouTubeSettings(familyId, kind);
  if (!settings) throw new GrowthAuthError("no_channel");
  return { kind, channelId: settings.channelId };
}

async function toActions(familyId: string, kind: Kind, rows: Row[]): Promise<Action[]> {
  if (!rows.length) return [];
  const [variants, titles] = await Promise.all([
    forFamily(familyId).select("growth_variants", VARIANT).in("action_id", rows.map(r => r.id)).order("version", { ascending: false }).returns<VariantRow[]>(),
    recentCatalog(familyId).then(c => c.videos, () => new Map<string, { title: string }>()),
  ]);
  failed(variants.error);
  return rows.map(r => actionSchema.parse({
    id: r.id, kind, videoId: r.video_id, title: titles.get(r.video_id)?.title ?? "", status: r.status, plan: planSchema.parse(r.plan), reason: r.reason, dueAt: r.due_at,
    chosenId: r.chosen_variant_id, evidence: r.evidence, result: r.result, version: r.version, updatedAt: new Date(r.updated_at).toISOString(),
    variants: (variants.data ?? []).filter(v => v.action_id === r.id).map(v => ({ id: v.id, slot: v.slot, version: v.version, at: new Date(v.created_at).toISOString(), content: variantContentSchema.parse({ field: v.field, ...v.content }) })),
  }));
}

export async function listActions(familyId: string, kind: Kind): Promise<Action[]> {
  const channel = await channelOf(familyId, kind);
  const { data, error } = await forFamily(familyId).select("growth_actions", COLUMNS).eq("kind", kind).eq("channel_id", channel.channelId).order("updated_at", { ascending: false }).limit(100).returns<Row[]>();
  failed(error);
  return toActions(familyId, kind, data ?? []);
}
async function rowOf(familyId: string, channel: Channel, column: "id" | "create_key", value: string): Promise<Row | null> {
  const { data, error } = await forFamily(familyId).select("growth_actions", COLUMNS).eq(column, value).eq("kind", channel.kind).eq("channel_id", channel.channelId).maybeSingle<Row>();
  failed(error);
  return data;
}
async function answer(familyId: string, channel: Channel, id: string): Promise<Action> {
  const row = await rowOf(familyId, channel, "id", id);
  if (!row) throw new GrowthAuthError("not_found");
  return (await toActions(familyId, channel.kind, [row]))[0]!;
}

/** One open decision per video. The same request twice makes one. */
export async function createAction(actor: Actor, kind: Kind, input: { key: string; videoId: string; plan: Plan }, fetchImpl: typeof fetch = fetch): Promise<Action> {
  const { familyId } = actor, channel = await channelOf(familyId, kind), scope = forFamily(familyId);
  const before = await rowOf(familyId, channel, "create_key", input.key);
  if (before) return answer(familyId, channel, before.id);
  // The upload itself says whose video it is. Only for the others Google is asked.
  const own = (await recentCatalog(familyId).catch(() => null))?.videos.get(input.videoId);
  if (own ? own.kind !== kind : (await assertOnChannel(familyId, kind, input.videoId, fetchImpl)).channelId !== channel.channelId) throw new GrowthAuthError("wrong_channel");
  const where = { kind, channel_id: channel.channelId, video_id: input.videoId }, request_id = randomUUID();
  const video = await scope.insert("growth_videos", { ...where, link_method: "none", changed_by: actor.userId, request_id });
  if (video.error && video.error.code !== "23505") failed(video.error);
  const { data, error } = await scope.insert("growth_actions", { ...where, plan: input.plan, create_key: input.key, changed_by: actor.userId, request_id }).select("id").single<{ id: string }>();
  if (error?.code === "23505") {
    const twin = await rowOf(familyId, channel, "create_key", input.key);
    if (!twin) throw new GrowthAuthError("already_open");
    return answer(familyId, channel, twin.id);
  }
  // The same video under the other role, or on a channel the family no longer publishes to.
  if (error?.code === "23503") throw new GrowthAuthError("wrong_channel");
  failed(error);
  return answer(familyId, channel, data!.id);
}

/** Only for the version the parent was looking at. */
async function update(actor: Actor, channel: Channel, row: Row, version: number, values: Record<string, unknown>) {
  if (row.version !== version) throw new GrowthAuthError("version_conflict");
  const { data, error } = await forFamily(actor.familyId).update("growth_actions", { ...values, changed_by: actor.userId, request_id: randomUUID() })
    .eq("id", row.id).eq("channel_id", channel.channelId).eq("version", version).select("version").returns<{ version: number }[]>();
  failed(error);
  if (!data?.length) throw new GrowthAuthError("version_conflict");
}

export async function changeAction(actor: Actor, kind: Kind, id: string, input: ChangeActionInput): Promise<Action> {
  const { familyId } = actor, channel = await channelOf(familyId, kind), row = await rowOf(familyId, channel, "id", id);
  if (!row) throw new GrowthAuthError("not_found");
  if (row.version !== input.version) throw new GrowthAuthError("version_conflict");
  if (!mayGo(row.status, input.to)) throw new GrowthAuthError("wrong_step");
  const values: Record<string, unknown> = input.to === "plan" ? { plan: input.plan } : { status: input.to, reason: null, due_at: null };
  switch (input.to) {
    case "plan": if (input.plan.field !== row.plan.field) throw new GrowthAuthError("invalid_data"); break;
    case "draft": values.chosen_variant_id = null; break;
    case "in_review": case "approved": {
      const [action] = await toActions(familyId, kind, [row]), latest = latestVariants(action!);
      if (!latest.length) throw new GrowthAuthError("wrong_step");
      if (input.to === "in_review") break;
      // An older version was replaced for a reason, so only the newest of a slot can be approved.
      const chosen = latest.find(v => v.id === input.variantId);
      if (!chosen) throw new GrowthAuthError("version_conflict");
      assertPublic(chosen.content, kind); values.chosen_variant_id = chosen.id; break;
    }
    case "observed": {
      const { day, url } = input.evidence;
      if (day > new Date(Date.now() + 864e5).toISOString().slice(0, 10) || !url.includes(row.video_id)) throw new GrowthAuthError("invalid_data");
      values.evidence = input.evidence; break;
    }
    case "evaluated": values.result = input.result; break;
    case "rejected": values.reason = input.reason; break;
    case "deferred": if (input.dueAt <= new Date().toISOString().slice(0, 10)) throw new GrowthAuthError("invalid_data"); Object.assign(values, { reason: input.reason, due_at: input.dueAt }); break;
    case "closed": break;
  }
  await update(actor, channel, row, input.version, values);
  return answer(familyId, channel, id);
}
const latestVariants = (a: Action) => [1, 2, 3].flatMap(slot => a.variants.find(v => v.slot === slot) ?? []);
function assertPublic(content: VariantContent, kind: Kind) {
  if (content.field === "title" && publicTextProblem(content.text, "title", [], kind === "adult")) throw new GrowthAuthError("unsafe_text");
}

/**
 * The next version of a slot. An approved decision goes back to a draft: what was approved is no
 * longer what is written. The action's own version is taken first, so two tabs can't both write.
 */
export async function addVariant(actor: Actor, kind: Kind, id: string, input: AddVariantInput): Promise<Action> {
  const { familyId } = actor, channel = await channelOf(familyId, kind), row = await rowOf(familyId, channel, "id", id);
  if (!row) throw new GrowthAuthError("not_found");
  if (row.version !== input.version) throw new GrowthAuthError("version_conflict");
  if (!mayEdit(row.status)) throw new GrowthAuthError("wrong_step");
  if (input.content.field !== row.plan.field) throw new GrowthAuthError("invalid_data");
  assertPublic(input.content, kind);
  const { field, ...content } = input.content, scope = forFamily(familyId);
  const last = await scope.select("growth_variants", "version").eq("action_id", id).eq("slot", input.slot).order("version", { ascending: false }).limit(1).returns<{ version: number }[]>();
  failed(last.error);
  await update(actor, channel, row, input.version, { status: "draft", chosen_variant_id: null });
  const { error } = await scope.insert("growth_variants", { action_id: id, slot: input.slot, version: (last.data?.[0]?.version ?? 0) + 1, field, content, changed_by: actor.userId, request_id: randomUUID() });
  if (error?.code === "23505") throw new GrowthAuthError("version_conflict");
  failed(error);
  return answer(familyId, channel, id);
}
