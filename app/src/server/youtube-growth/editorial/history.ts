import "server-only";
import { historySchema, statusSchema, videoIdSchema, type History, type Kind } from "@/lib/youtube-growth/contracts";
import { forFamily } from "@/server/db/family-scope";
import { GrowthAuthError } from "../auth/google";
import { channelOf } from "./actions";

type Snapshot = Record<string, unknown> | null;
interface Row { id: number | string; video_id: string | null; event: string; target_id: string; before: Snapshot; after: Snapshot; occurred_at: string }
const PAGE = 50;
const status = (s: Snapshot) => statusSchema.safeParse(s?.status).data ?? null;

/** The journal the database writes itself, told in our own few words. */
export async function readHistory(familyId: string, kind: Kind, params: URLSearchParams): Promise<History> {
  const channel = await channelOf(familyId, kind), video = params.get("video"), before = params.get("before");
  if ((video && !videoIdSchema.safeParse(video).success) || (before && !/^[1-9]\d{0,14}$/.test(before))) throw new GrowthAuthError("invalid_data");
  let query = forFamily(familyId).select("growth_events", "id,video_id,event,target_id,before,after,occurred_at").eq("kind", kind).eq("channel_id", channel.channelId);
  if (video) query = query.eq("video_id", video);
  if (before) query = query.lt("id", Number(before));
  const { data, error } = await query.order("id", { ascending: false }).limit(PAGE + 1).returns<Row[]>();
  if (error) throw new GrowthAuthError("storage_unavailable");
  const rows = data ?? [], shown = rows.slice(0, PAGE);
  return historySchema.parse({
    entries: shown.map(r => {
      const from = status(r.before), to = status(r.after), content = r.after?.content as { text?: string; brief?: string } | undefined, version = r.after?.version ?? r.after?.revision;
      const event = r.event === "video.linked" ? "link" : r.event === "batch.committed" ? "import" : r.event === "variant.added" ? "variant" : r.event === "action.created" ? "created" : from === to ? "edited" : "step";
      return {
        id: Number(r.id), at: new Date(r.occurred_at).toISOString(), videoId: r.video_id, event, from, to, version: typeof version === "number" ? version : null,
        actionId: r.event.startsWith("action.") ? r.target_id : r.event === "variant.added" ? r.after?.action_id ?? null : null,
        note: event === "variant" ? content?.text ?? content?.brief ?? null : event === "link" ? (r.after?.link_method === "none" ? "Зв’язок прибрано" : "Зв’язано з уроком") : (r.after?.reason as string | undefined) ?? null,
      };
    }),
    next: rows.length > PAGE ? Number(shown.at(-1)!.id) : null,
  });
}
