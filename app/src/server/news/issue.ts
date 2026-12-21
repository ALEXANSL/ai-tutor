import "server-only";
import { createServiceClient } from "@/server/supabase/clients";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { callStructured, defaultRouterDeps } from "@/server/ai/router";
import { seededRoute, type Model } from "@/server/ai/seeded-route";
import { retrieveOpenAiWebAnswer, startOpenAiBackground } from "@/server/ai/providers/openai";
import { estimateCostUsd, selectModel } from "@/server/ai/policy";
import { getBudgetState, loadPrice, recordCall } from "@/server/ai/store";
import { BudgetBlockedError } from "@/server/ai/types";
import type { ModelRoute } from "@/server/ai/types";
import { promptSection } from "@/server/prompt-sections";
import { ownerRules } from "@/server/quality/rules";
import { scheduleDeck } from "@/server/decks/lesson-deck";
import { getDeck, updateDeck } from "@/server/decks/store";
import { saveDeckBackup } from "@/server/decks/backup";
import { queueNewsOnYouTube } from "@/server/youtube/course-publish";
import {
  acceptVerdict, issueTitle, keepFoundCandidates, lastFullWeek, lastSevenDays, newsFinalSchema, newsGatherSchema, newsVerifySchema, pageText, safeSourceUrl, weeklyIssueDue,
  NEWS_MAX_ITEMS, NEWS_MIN_ITEMS, type NewsCandidate, type NewsWeek,
} from "@/lib/ai-news";
import { kickReelRender, reelsToRender, reelsToWrite, writeReelRound } from "./reel";
import { uploadIssueReels } from "./reel-publish";
import { quotaWaitText, YouTubeError } from "@/server/youtube/client";
import { REEL_LANGS } from "@/lib/news-reel";
import { createNewsIssue, listNewsIssues, NEWS_ISSUE, newsIssueId, readNewsIssue, readNewsSettings, saveNewsIssue, type NewsIssue } from "./store";

/**
 * D-237 (Alex 2026-12-19): the weekly AI news issue for @AI-TUTOR-EDU, step by step, driven by the
 * five-minute supervisor (no button to press): search the week's top news on primary sources →
 * an independent check of every item on its own source page (a word-for-word quote the server finds
 * on the page, or the item is dropped) → a narrated deck told only from the checked material → a
 * final fact check of the finished deck against that material (one automatic rewrite, then held) →
 * the adult channel's upload line, own playlist, source links in the description.
 */
const GPT: Model = { provider: "openai", model: "gpt-5.4" };
const OPUS: Model = { provider: "anthropic", model: "claude-opus-5-5" };
const GATHER_SEARCHES = 20;
const MINUTE = 60_000;
/** A running step owns the issue this long (a step ends within one 300-second invocation). */
const STEP_LOCK = 6 * MINUTE;
const PAGE_MAX_CHARS = 40_000;
/** A deck that is still not ready after this long is reported, not waited for forever. */
const DECK_GIVE_UP = 36 * 60 * MINUTE;
const MAX_FAILURES = 4;
/** Rewrites after a failed final fact check before the issue is held (2026-12-21: one was not enough). */
const MAX_REMAKES = 2;
/** A render that has not reported for this long is asked again (one render takes 2–4 minutes). */
const UPLOAD_RETRY = 90 * MINUTE;
const RENDER_NUDGE = 12 * MINUTE;
export const NEWS_SUBJECT_CODE = "ai_news";

async function webRoute(family: string, role: string, primary: Model, fallback: Model, searches: number, maxTokens = 12000): Promise<ModelRoute> {
  const route = await seededRoute(family, role, { primary, fallback, maxTokens });
  return { ...route, params: { ...route.params, web_search: route.params.web_search ?? { max_calls: searches } } };
}
const plainRoute = (family: string, role: string, primary: Model, fallback: Model, maxTokens = 8000) => seededRoute(family, role, { primary, fallback, maxTokens });
const withRoute = (route: ModelRoute) => ({ ...defaultRouterDeps, loadRoute: async () => route });

/** The search may run this long in OpenAI background mode before it is started again. */
const GATHER_WAIT = 40 * MINUTE;
type GatherStep = { pending: true; call: { id: string; at: string } } | { pending: false; candidates: NewsCandidate[]; notes: string; costUsd: number; model: string; searches: number };

/**
 * The week's candidates from primary sources; only pages the search really returned are kept.
 * 2026-12-21: the first real issue showed a 20-search answer takes longer than one function run
 * (OpenAI timed out after 170 s) and the reserve model has no web search, so it honestly found
 * nothing. Now the search runs in OpenAI background mode: one pass starts it, later passes collect it.
 * There is no reserve without web search: without OpenAI the step waits and is tried again.
 */
async function gather(family: string, id: string, issue: NewsIssue, deps: NewsGatherDeps = defaultGatherDeps): Promise<GatherStep> {
  const route = await webRoute(family, "news.gather", GPT, OPUS, GATHER_SEARCHES, 14000);
  if (!issue.gatherCall) {
    // The same budget rule as every routed call: a family at its limit starts no new paid search
    // (an already started one is still collected below).
    const choice = selectModel(route, await deps.budgetState(family), {});
    if (!choice.ok) throw new BudgetBlockedError(choice.reason, "news.gather");
    const responseId = await deps.start({
      model: route.primary_provider === "openai" ? route.primary_model : GPT.model,
      system: `${promptSection("ai_news.md", "gather")}\n\n${await ownerRules(family, ["youtube"])}`,
      prompt: JSON.stringify({ period: { start: issue.week.start, end: issue.week.end, label: issue.week.label }, today: new Date().toISOString().slice(0, 10) }),
      schema: newsGatherSchema, params: route.params,
    });
    return { pending: true, call: { id: responseId, at: new Date().toISOString() } };
  }
  const call = issue.gatherCall;
  const answer = await deps.retrieve(call.id, newsGatherSchema);
  if ("ended" in answer) throw new GatherRestart(`Пошук новин завершився без відповіді (${answer.ended}) — запускаю його знову.`);
  if ("pending" in answer) {
    if (Date.now() - Date.parse(call.at) > GATHER_WAIT) throw new GatherRestart("Пошук новин не завершився за 40 хвилин — запускаю його знову.");
    return { pending: true, call };
  }
  const model = route.primary_provider === "openai" ? route.primary_model : GPT.model;
  const costUsd = estimateCostUsd(await deps.loadPrice("openai", model), answer.usage);
  await deps.recordCall(family, { role: "news.gather", provider: "openai", model, status: answer.data.failure ? "error" : "ok", input_tokens: answer.usage.inputTokens, output_tokens: answer.usage.outputTokens, cached_input_tokens: answer.usage.cachedInputTokens ?? 0, cache_write_tokens: 0, cost_usd: costUsd, latency_ms: Date.now() - Date.parse(call.at), fallback_used: false, ref_table: "jobs", ref_id: id, ...(answer.data.failure ? { error: answer.data.failure.code } : {}) });
  if (answer.data.failure) throw new GatherRestart(`Пошук новин повернув неповну відповідь (${answer.data.failure.code}) — запускаю його знову.`);
  const result = answer.data.result as { items: NewsCandidate[]; notes: string };
  return { pending: false, candidates: keepFoundCandidates(result.items, answer.sources), notes: result.notes, costUsd, model: `openai/${model}`, searches: answer.usage.webSearches ?? 0 };
}
/** A search to run again from the start (counts as a failed try). */
class GatherRestart extends Error {}
export interface NewsGatherDeps {
  start: typeof startOpenAiBackground;
  retrieve: typeof retrieveOpenAiWebAnswer;
  loadPrice: typeof loadPrice;
  recordCall: typeof recordCall;
  budgetState: typeof getBudgetState;
}
const defaultGatherDeps: NewsGatherDeps = { start: (req) => startOpenAiBackground(req), retrieve: (id, schema) => retrieveOpenAiWebAnswer(id, schema), loadPrice, recordCall, budgetState: getBudgetState };

/** The visible text of the source page, or null when the site does not let our server read it. */
export async function fetchSourcePage(url: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  let safe = safeSourceUrl(url);
  if (!safe) return null;
  try {
    // Redirects are followed by hand (at most 3), each target checked like the first address.
    let response: Response | null = null;
    for (let hop = 0; hop < 4 && safe; hop++) {
      response = await fetchImpl(safe, {
        headers: { "user-agent": "Mozilla/5.0 (compatible; AI-TUTOR-fact-check/1.0)", accept: "text/html,application/xhtml+xml,text/plain;q=0.9" },
        redirect: "manual", signal: AbortSignal.timeout(15_000),
      });
      if (response.status < 300 || response.status >= 400) break;
      const target: string | null = response.headers.get("location");
      safe = target ? safeSourceUrl(new URL(target, safe).toString()) : null;
      response = null;
    }
    if (!response?.ok) return null;
    const type = response.headers.get("content-type") ?? "";
    if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) return null;
    const raw = (await response.text()).slice(0, 3_000_000);
    const text = /html/i.test(type) ? pageText(raw) : raw;
    // A bot wall or an empty app shell is not the article.
    if (text.length < 400 || /just a moment|enable javascript|verify you are human|access denied/i.test(text.slice(0, 600))) return null;
    return text.slice(0, PAGE_MAX_CHARS);
  } catch { return null; }
}

/** One candidate checked by a model other than the finder (Claude), on the page our server read. */
async function verifyOne(family: string, id: string, issue: NewsIssue, item: NewsCandidate) {
  const page = await fetchSourcePage(item.sourceUrl);
  const prompt = JSON.stringify({ period: issue.week, news: item, ...(page ? { page } : {}) });
  if (page) {
    const route = await plainRoute(family, "news.verify", OPUS, GPT);
    const answer = await callStructured("news.verify", { system: promptSection("ai_news.md", "verify"), prompt, schema: newsVerifySchema }, { familyId: family, ref: { table: "jobs", id } }, withRoute(route));
    return { result: acceptVerdict(item, answer.result, issue.week, page), costUsd: answer.costUsd, model: `${answer.model.provider}/${answer.model.model}` };
  }
  // The site does not let a server read it (a bot wall): the checker opens the source itself with web search.
  const route = await webRoute(family, "news.verify_web", GPT, OPUS, 4, 6000);
  const answer = await callStructured("news.verify_web", { system: promptSection("ai_news.md", "verify_web"), prompt, schema: newsVerifySchema }, { familyId: family, ref: { table: "jobs", id } }, withRoute(route));
  // Without the page text, the checker must have really opened the source's own site.
  const host = new URL(item.sourceUrl).hostname.replace(/^www\./, "");
  const opened = (answer.sources ?? []).some(s => { try { return new URL(s.url).hostname.replace(/^www\./, "").endsWith(host); } catch { return false; } });
  const result = opened ? acceptVerdict(item, answer.result, issue.week, null)
    : { dropped: { headline: item.headline, sourceUrl: item.sourceUrl, reason: "сторінку джерела не вдалося відкрити для перевірки" } };
  return { result, costUsd: answer.costUsd, model: `${answer.model.provider}/${answer.model.model}` };
}

const VERIFY_PARALLEL = 4;

async function verifyBatch(family: string, id: string, issue: NewsIssue, deadline: number) {
  const candidates = issue.candidates ?? [];
  let current = issue;
  let from = issue.checked ?? 0;
  while (from < candidates.length && Date.now() < deadline - 100_000) {
    const batch = candidates.slice(from, from + VERIFY_PARALLEL);
    // Codex review #391: a technical failure (provider down, no money) is not a verdict: the step is
    // deferred and the same candidates are checked again on the next pass, never marked as checked.
    const settled = await Promise.allSettled(batch.map(item => verifyOne(family, id, current, item)));
    const failed = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (failed) throw failed.reason instanceof Error ? failed.reason : new Error(String(failed.reason));
    const results = settled.map(r => (r as PromiseFulfilledResult<Awaited<ReturnType<typeof verifyOne>>>).value);
    const verified = [...current.verified], dropped = [...current.dropped];
    for (const r of results) {
      if ("ok" in r.result) verified.push(r.result.ok);
      else dropped.push(r.result.dropped);
    }
    from += batch.length;
    current = await saveNewsIssue(family, id, current, { verified, dropped, checked: from, costUsd: current.costUsd + results.reduce((s, r) => s + r.costUsd, 0),
      models: { ...current.models, ...(results.find(r => r.model) ? { verify: results.find(r => r.model)!.model } : {}) } });
  }
  return current;
}

/** The checked items in the finder's order (most interesting first), at most NEWS_MAX_ITEMS. */
const chosen = (issue: NewsIssue) => {
  const order = new Map((issue.candidates ?? []).map((c, i) => [c.sourceUrl, i]));
  return [...issue.verified].sort((a, b) => (order.get(a.sourceUrl) ?? 99) - (order.get(b.sourceUrl) ?? 99)).slice(0, NEWS_MAX_ITEMS);
};
/** D-250: a 60–80 second video carries the week's top five at most. */
const REEL_MAX_ITEMS = 5;

/** The finished deck against the checked material (Claude; GPT reserve), every slide. */
async function finalCheck(family: string, id: string, issue: NewsIssue) {
  const deck = await getDeck(family, issue.deckId!);
  const slides = (deck?.generated?.plan?.slides ?? []).map((s, i) => ({
    slide: i + 1, heading: s.heading, takeaway: s.takeaway, narration: deck!.slides[i]?.narration ?? s.narration,
    ...(s.example && s.example.kind !== "none" ? { example: `${s.example.source}\n${s.example.result}`.trim() } : {}),
  }));
  const route = await plainRoute(family, "news.final", OPUS, GPT, 8000);
  const answer = await callStructured("news.final", {
    system: promptSection("ai_news.md", "final"),
    prompt: JSON.stringify({ news: issue.verified.map(({ headline, company, publishedDate, facts, quotes, sourceName, sourceUrl }) => ({ headline, company, publishedDate, facts, quotes, sourceName, sourceUrl })), slides }).slice(0, 120_000),
    schema: newsFinalSchema,
  }, { familyId: family, ref: { table: "jobs", id } }, withRoute(route));
  return { final: answer.result, costUsd: answer.costUsd, model: `${answer.model.provider}/${answer.model.model}` };
}

/** One automatic rewrite with the checker's findings (the old ready deck is kept aside). */
async function remakeDeck(family: string, deckId: string, notes: string) {
  const deck = await getDeck(family, deckId);
  if (!deck?.generated || deck.state === "processing") return;
  if (deck.state === "ready") await saveDeckBackup(family, deckId, deck).catch(() => undefined);
  const previousOutline = deck.generated.plan?.slides.map((s, i) => `${i + 1}. ${s.heading.slice(0, 150)} — ${s.takeaway.slice(0, 180)}`).join("\n").slice(0, 11000);
  await updateDeck(family, deckId, deck, {
    state: "processing", error: "", retry: null, slides: [], video: null, voice: undefined,
    generated: { href: deck.generated.href, wishes: deck.generated.wishes, source: deck.generated.source, standaloneCourse: deck.generated.standaloneCourse, ...(deck.generated.course ? { course: deck.generated.course } : {}), revisionNotes: notes.slice(0, 3000), ...(previousOutline ? { previousOutline } : {}) },
  });
  await scheduleDeck(family, deckId);
}

/** Runs the issue's current step (and the next ones while time allows). Never throws: a failure is written on the issue. */
export async function runNewsStep(family: string, id: string, deadline = Date.now() + 270_000, gatherDeps: NewsGatherDeps = defaultGatherDeps) {
  let issue = await readNewsIssue(family, id);
  if (!issue || ["published", "held", "failed"].includes(issue.state)) return issue;
  if (issue.stepAt && Date.now() - Date.parse(issue.stepAt) < STEP_LOCK) return issue;
  issue = await saveNewsIssue(family, id, issue, { stepAt: new Date().toISOString() });
  try {
    if (issue.state === "gathering") {
      const found = await gather(family, id, issue, gatherDeps);
      if (found.pending) return await saveNewsIssue(family, id, issue, { gatherCall: found.call, stepAt: undefined });
      // A search that did not search the web found nothing true: try again rather than give up the week.
      if (found.searches === 0 && found.candidates.length === 0) throw new GatherRestart("Пошук новин не відкрив жодної сторінки — запускаю його знову.");
      issue = await saveNewsIssue(family, id, issue, {
        gatherCall: undefined, candidates: found.candidates, searchNotes: found.notes, checked: 0, costUsd: issue.costUsd + found.costUsd, models: { ...issue.models, gather: found.model },
        ...(found.candidates.length < NEWS_MIN_ITEMS ? { state: "held", error: `Пошук знайшов лише ${found.candidates.length} новин із першоджерелами — замало для випуску.` } : { state: "verifying" }),
      });
    }
    if (issue.state === "verifying" && Date.now() < deadline - 100_000) {
      issue = await verifyBatch(family, id, issue, deadline);
      if ((issue.checked ?? 0) >= (issue.candidates?.length ?? 0)) {
        issue = await saveNewsIssue(family, id, issue, issue.verified.length < NEWS_MIN_ITEMS
          ? { state: "held", error: `Перевірку за першоджерелами пройшли лише ${issue.verified.length} новин — замало для чесного випуску.` }
          : { state: "writing" });
      }
    }
    // D-250: the issue is a vertical video with the presenter, in Ukrainian and English.
    if (issue.state === "writing") {
      if (!issue.reels) issue = await saveNewsIssue(family, id, issue, { verified: chosen(issue).slice(0, REEL_MAX_ITEMS), reels: {} });
      for (const lang of reelsToWrite(issue)) {
        if (Date.now() > deadline - 150_000) break;
        await writeReelRound(family, id, issue, lang);
        issue = (await readNewsIssue(family, id))!;
        if (reelsToWrite(issue).includes(lang)) break; // one round per pass: the next pass rewrites with the notes
      }
      if (!reelsToWrite(issue).length) {
        issue = reelsToRender(issue).length
          ? await saveNewsIssue(family, id, issue, { state: "rendering", renderAt: new Date().toISOString(), error: undefined })
          : await saveNewsIssue(family, id, issue, { state: "held", error: `Сценарій не пройшов перевірку фактів: ${REEL_LANGS.map(l => issue!.reels?.[l]?.error).filter(Boolean).join(" ")}`.slice(0, 800) });
        if (issue.state === "rendering") await kickReelRender(family, id, issue.updatedAt);
      }
    }
    // The render function reports back on the issue; a render that went quiet is asked again.
    if (issue.state === "rendering" && Date.now() - Date.parse(issue.renderAt ?? issue.createdAt) > RENDER_NUDGE) {
      issue = await saveNewsIssue(family, id, issue, { renderAt: new Date().toISOString() });
      await kickReelRender(family, id, `nudge-${issue.renderAt}`);
    }
    if (issue.state === "review" && (issue.approvedAt || (await readNewsSettings(family)).autoPublish)) issue = await saveNewsIssue(family, id, issue, { state: "uploading" });
    if (issue.state === "uploading" && !(issue.uploadAfter && Date.now() < Date.parse(issue.uploadAfter))) {
      try {
        issue = (await uploadIssueReels(family, id)) ?? issue;
        if (issue.uploadAfter) issue = await saveNewsIssue(family, id, issue, { uploadAfter: undefined });
      } catch (error) {
        // YouTube's daily channel limit or API quota: try again later instead of every 5 minutes (each try spends API units).
        if (!(error instanceof YouTubeError && error.code === "quota")) throw error;
        const after = new Date(Date.now() + UPLOAD_RETRY).toISOString();
        issue = await saveNewsIssue(family, id, issue, { uploadAfter: after, error: quotaWaitText(error).replace("через 3 години", "через півтори години") });
      }
    }
    if (issue.state === "deck" && issue.deckId) {
      const deck = await getDeck(family, issue.deckId);
      const ready = deck?.state === "ready" && deck.slides.length > 0 && deck.slides.every(s => s.ready);
      if (ready) issue = await saveNewsIssue(family, id, issue, { state: "checking" });
      else if (Date.now() - Date.parse(issue.deckAt ?? issue.createdAt) > DECK_GIVE_UP && deck?.state === "error") issue = await saveNewsIssue(family, id, issue, { state: "failed", error: `Презентація випуску не підготувалася: ${deck.error}`.slice(0, 500) });
    }
    if (issue.state === "checking" && Date.now() < deadline - 120_000) {
      const round = (issue.final?.round ?? 0) + 1;
      const checked = await finalCheck(family, id, issue);
      const final = { ...checked.final, at: new Date().toISOString(), model: checked.model, round };
      issue = await saveNewsIssue(family, id, issue, { final, costUsd: issue.costUsd + checked.costUsd });
      if (final.verdict === "pass") {
        await queueNewsOnYouTube(family, issue.deckId!);
        issue = await saveNewsIssue(family, id, issue, { state: "queued", error: undefined });
      } else if ((issue.remakes ?? (issue.remade ? 1 : 0)) < MAX_REMAKES) {
        const notes = ["Фінальна перевірка фактів знайшла проблеми. Виправ їх: скажи лише те, що є в матеріалі випуску.", ...final.problems.map(p => `Слайд ${p.slide}: «${p.claim}» — ${p.why}`)].join("\n");
        await remakeDeck(family, issue.deckId!, notes);
        issue = await saveNewsIssue(family, id, issue, { state: "deck", remade: true, remakes: (issue.remakes ?? (issue.remade ? 1 : 0)) + 1, deckAt: new Date().toISOString() });
      } else {
        issue = await saveNewsIssue(family, id, issue, { state: "held", error: `Фінальна перевірка фактів не пройдена й після переписування: ${final.report}`.slice(0, 800) });
      }
    }
    if (issue.failures) issue = await saveNewsIssue(family, id, issue, { failures: 0 });
    if (issue.state === "queued" && issue.deckId) {
      const deck = await getDeck(family, issue.deckId);
      if (deck?.youtube?.state === "ready" && deck.youtube.videoId) issue = await saveNewsIssue(family, id, issue, { state: "published", videoId: deck.youtube.videoId });
    }
  } catch (error) {
    const message = (error as Error).message ?? "помилка";
    console.error(`news issue ${id} step deferred: ${message}`);
    // A paid call that failed (no money, a provider down) is tried again by the next supervisor pass;
    // money and keys may take hours, anything else stops after a few tries with the reason on the panel.
    const failures = (issue.failures ?? 0) + 1;
    const money = /кошт|баланс|quota|credit|ліміт|budget|uploadLimit|rateLimit/iu.test(message);
    issue = await saveNewsIssue(family, id, issue, { error: message.slice(0, 500), failures, ...(error instanceof GatherRestart ? { gatherCall: undefined } : {}), ...(!money && failures >= MAX_FAILURES ? { state: "failed" as const } : {}) }).catch(() => issue!);
  }
  return saveNewsIssue(family, id, issue, { stepAt: undefined }).catch(() => issue);
}

/** Starts an issue for the week (once per week; a repeat returns the existing one). */
export async function startNewsIssue(family: string, week: NewsWeek, manual = false) {
  const id = newsIssueId(family, week);
  const now = new Date().toISOString();
  await createNewsIssue(family, id, { version: 1, week, title: issueTitle(week), state: "gathering", createdAt: now, updatedAt: now, verified: [], dropped: [], costUsd: 0, ...(manual ? { manual: true } : {}) });
  return id;
}

/** «Зробити випуск зараз»: the seven days up to today. */
export const startNewsIssueNow = async (family: string) => startNewsIssue(family, lastSevenDays(new Date(), await getFamilyTimezone(forFamily(family))), true);

/**
 * The supervisor's pass (every five minutes): the Monday issue for families that switched news on,
 * then one step of every issue still in work. Steps are short and resume on the next pass.
 */
export async function superviseNews(now = Date.now(), deadline = now + 270_000) {
  const db = createServiceClient();
  const { data: families } = await db.from("jobs").select("family_id,payload").eq("type", "news.settings").returns<{ family_id: string; payload: { enabled?: boolean } }[]>();
  for (const row of families ?? []) {
    if (row.payload?.enabled !== true) continue;
    try {
      const settings = await readNewsSettings(row.family_id);
      if (!settings.enabled) continue;
      const last = (await listNewsIssues(row.family_id, 1))[0];
      const timeZone = await getFamilyTimezone(forFamily(row.family_id));
      if (weeklyIssueDue(new Date(now), last?.createdAt ?? null, timeZone)) await startNewsIssue(row.family_id, lastFullWeek(new Date(now), timeZone));
    } catch (error) { console.warn("news weekly start deferred", row.family_id, (error as Error).message); }
  }
  const since = new Date(now - 14 * 24 * 60 * MINUTE).toISOString();
  const { data: issues } = await db.from("jobs").select("id,family_id,state:payload->>state").eq("type", NEWS_ISSUE).gte("created_at", since)
    .in("payload->>state", ["gathering", "verifying", "writing", "deck", "checking", "queued", "rendering", "review", "uploading"]).limit(10).returns<{ id: string; family_id: string; state: string }[]>();
  let stepped = 0;
  for (const row of issues ?? []) {
    if (Date.now() > deadline - 60_000) break;
    await runNewsStep(row.family_id, row.id, deadline).catch(error => console.warn("news step deferred", row.id, (error as Error).message));
    stepped++;
  }
  return stepped;
}
