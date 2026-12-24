import "server-only";
import { videoCostSchema, type Cost, type CostPart, type Kind, type Money, type VideoCost } from "@/lib/youtube-growth/contracts";
import { addDays, youtubeDay, type Period } from "@/lib/youtube-growth/contracts/period";
import { forFamily } from "@/server/db/family-scope";
import { GrowthAuthError } from "../auth/google";
import { recentCatalog, type Catalog } from "../catalog/known";

/** One payment. `amount` is null when nobody knows the price. */
export interface Payment { id: string; work: string; part: CostPart; currency: string; amount: number | null; at: string }
const PARTS: CostPart[] = ["text", "pictures", "voice", "checks", "publishing"];
const SCALE = 1e8;

/** G4: a payment counts once, currencies stay apart, and an unknown price is not a zero. */
export function sumCosts(payments: Payment[]): Cost {
  const seen = new Map<string, Payment>();
  for (const p of payments) if (!seen.has(p.id)) seen.set(p.id, p);
  const all = [...seen.values()], days = all.map(p => youtubeDay(new Date(p.at))).sort();
  const total = (list: Payment[]): Money[] => {
    const sums = new Map<string, number>();
    for (const p of list) if (p.amount) sums.set(p.currency, (sums.get(p.currency) ?? 0) + Math.round(p.amount * SCALE));
    return [...sums].sort(([a], [b]) => a.localeCompare(b)).map(([currency, units]) => ({ currency, amount: units / SCALE }));
  };
  return {
    total: total(all), unknown: all.filter(p => p.amount === null).length, from: days[0] ?? null, to: days.at(-1) ?? null,
    parts: PARTS.map(part => ({ part, total: total(all.filter(p => p.part === part)) })).filter(p => p.total.length),
  };
}

export function partOf(role: string): CostPart {
  if (role === "passive_narration" || role.startsWith("audiobook.")) return "voice";
  if (["deck.illustration", "deck.art", "studio.illustration", "studio.design"].includes(role)) return "pictures";
  if (role.startsWith("youtube.")) return role === "youtube.quality" ? "checks" : "publishing";
  if (["deck.review", "deck.look", "deck.slide_check", "studio.review", "studio.review_full", "voice_transcription", "lesson_review", "safety_moderator"].includes(role) || role.startsWith("quality.")) return "checks";
  return "text";
}

interface CallRow { id: string; ref_id: string; role: string; status: string; cost_usd: number | string | null; created_at: string }
const PAGE = 1000;
/** By job, or by YouTube days. In pages, because the database hands out a thousand rows at most. */
async function readPayments(familyId: string, which: { works: string[] } | { days: Period }): Promise<Payment[]> {
  const found: Payment[] = [];
  if ("works" in which && !which.works.length) return found;
  for (let after = ""; ;) {
    let query = forFamily(familyId).select("ai_calls", "id,ref_id,role,status,cost_usd,created_at").eq("ref_table", "jobs");
    // Pacific days end up to eight hours after UTC ones. The exact day is checked below.
    query = "works" in which ? query.in("ref_id", which.works) : query.gte("created_at", `${which.days.from}T00:00:00Z`).lt("created_at", `${addDays(which.days.to, 2)}T00:00:00Z`);
    if (after) query = query.gt("id", after);
    const { data, error } = await query.order("id", { ascending: true }).limit(PAGE).returns<CallRow[]>();
    if (error) { console.error(`growth costs: ${error.code ?? "unknown"}`); throw new GrowthAuthError("storage_unavailable"); }
    for (const r of data ?? []) {
      const at = new Date(r.created_at).toISOString(), day = youtubeDay(new Date(at)), cost = Number(r.cost_usd ?? 0);
      if ("days" in which && (day < which.days.from || day > which.days.to)) continue;
      // The router writes 0 for a finished call when the model has no price. A refused call costs nothing.
      found.push({ id: r.id, work: r.ref_id, part: partOf(r.role), currency: "USD", amount: cost > 0 ? cost : r.status === "ok" ? null : 0, at });
    }
    if ((data?.length ?? 0) < PAGE) return found;
    after = data!.at(-1)!.id;
  }
}

/** A project of one lesson is that lesson's own cost. A course's common part stays apart. */
const projectOf = (catalog: Catalog, lesson: string) => [...catalog.works].find(([, w]) => w.lessons?.includes(lesson));

export async function readVideoCost(familyId: string, kind: Kind, videoId: string): Promise<VideoCost> {
  const catalog = await recentCatalog(familyId).catch(() => { throw new GrowthAuthError("storage_unavailable"); }), video = catalog.videos.get(videoId);
  if (!video || video.kind !== kind) return { state: "not_ours" };
  const project = projectOf(catalog, video.jobId), shared = project && project[1].lessons!.length > 1 ? project : null;
  const payments = await readPayments(familyId, { works: [video.jobId, ...(project ? [project[0]] : [])] });
  return videoCostSchema.parse({
    state: "ok", title: catalog.works.get(video.jobId)?.title || video.title, cost: sumCosts(shared ? payments.filter(p => p.work !== shared[0]) : payments),
    shared: shared && { title: shared[1].title, lessons: shared[1].lessons!.length, cost: sumCosts(payments.filter(p => p.work === shared[0])) },
  });
}

/** What the channel's videos cost in those days, whatever day they come out. */
export async function readWeekCosts(familyId: string, kind: Kind, days: Period) {
  const [catalog, all] = await Promise.all([recentCatalog(familyId), readPayments(familyId, { days })]);
  const owner = new Map<string, string>();
  for (const [id, w] of catalog.works) if (w.lessons?.length === 1 && catalog.works.has(w.lessons[0]!)) owner.set(id, w.lessons[0]!);
  // A project may be marked for one audience and its lesson go to the other channel: the lesson decides.
  const groups = new Map<string, Payment[]>();
  for (const p of all) { const work = owner.get(p.work) ?? p.work; if (catalog.works.get(work)?.kind === kind) groups.set(work, [...(groups.get(work) ?? []), p]); }
  const works = [...groups].map(([id, list]) => ({ id, title: catalog.works.get(id)!.title, shared: (catalog.works.get(id)!.lessons?.length ?? 0) > 1, cost: sumCosts(list) }));
  return { cost: sumCosts([...groups.values()].flat()), works: works.sort((a, b) => (b.cost.total[0]?.amount ?? 0) - (a.cost.total[0]?.amount ?? 0) || a.id.localeCompare(b.id)) };
}
