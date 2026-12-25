import "server-only";
import { getServerSecret } from "@/server/env";
import { createServiceClient } from "@/server/supabase/clients";
import { ask, change, loadSession } from "@/server/brainstorm/service";
import { privateWords } from "@/server/brainstorm/backlog";
import { AGENTS, BRAINSTORM_TYPE, round6, type Agent, type BrainstormSession } from "@/lib/brainstorm";
import { redactPublic } from "@/lib/brainstorm-materials";
import {
  MAX_REVIEWS_PER_PR, MAX_REVIEWS_PER_SESSION, combinedVerdict, planTagOf, prReviewPrompt, reviewComment, reviewSchema, trimDiff,
  type PrReview, type ReviewBy,
} from "@/lib/brainstorm-review";

/**
 * D-178: the three brainstorm AIs review every PR of a plan task. A GitHub Action (no secrets) or
 * Alex's button names the PR; everything else is read from GitHub itself, so a stranger cannot make
 * the app pay: only PRs from branches of this repository (collaborators), with a `[plan <tag> …]`
 * title of an existing plan, once per commit, within caps. The result is saved on the session and,
 * with GITHUB_BACKLOG_TOKEN (Pull requests: write), posted as one PR comment for the author agent.
 */
const REPO = "ALEXANSL/ai-tutor";
const API = `https://api.github.com/repos/${REPO}`;
const RUNNING_STALE_MS = 10 * 60 * 1000;

type Pr = { number: number; title: string; body: string | null; state: string; html_url: string; head: { sha: string; repo: { full_name: string } | null } };
export type ReviewOutcome = { status: "done"; review: PrReview } | { status: "skip"; reason: string };

function headers(accept = "application/vnd.github+json") {
  const token = getServerSecret("GITHUB_BACKLOG_TOKEN");
  return { Accept: accept, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ai-tutor-review", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

async function github(path: string, accept?: string, fetchImpl: typeof fetch = fetch) {
  const res = await fetchImpl(`${API}${path}`, { headers: headers(accept), signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return res;
}

async function sessionByTag(tag: string) {
  const { data, error } = await createServiceClient().from("jobs").select("family_id, id").eq("type", BRAINSTORM_TYPE).like("payload->>id", `${tag}%`).limit(2);
  if (error || !data?.length || data.length > 1) return null;
  const row = data[0] as { family_id: string; id: string };
  const s = await loadSession(row.family_id, row.id);
  return s ? { familyId: row.family_id, s } : null;
}

class Skip extends Error {}

/** Reviews one PR (if it belongs to a plan and was not reviewed at this commit yet). */
export async function reviewPr(prNumber: number, opts: { familyId?: string; fetchImpl?: typeof fetch } = {}): Promise<ReviewOutcome> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const pr = (await (await github(`/pulls/${prNumber}`, undefined, fetchImpl)).json()) as Pr;
  if (pr.head.repo?.full_name !== REPO) return { status: "skip", reason: "PR не з гілки цього репозиторію" };
  if (pr.state !== "open") return { status: "skip", reason: "PR уже закритий" };
  const tag = planTagOf(pr.title);
  if (!tag) return { status: "skip", reason: "у назві PR немає [plan …]" };
  const found = await sessionByTag(tag.tag);
  if (!found || !found.s.devPlan || found.s.private) return { status: "skip", reason: "план не знайдено" };
  const { familyId, s } = found;
  if (opts.familyId && opts.familyId !== familyId) return { status: "skip", reason: "план не знайдено" };
  if (!opts.familyId && s.devPlan!.autoReview === false) return { status: "skip", reason: "автоматичну перевірку вимкнено" };

  const sha = pr.head.sha;
  const startedAt = new Date().toISOString();
  const entry: PrReview = { pr: pr.number, sha, title: pr.title.slice(0, 200), taskId: tag.taskId, state: "running", reviews: [], costUsd: 0, at: startedAt };
  try {
    await change(familyId, s.id, cur => {
      const list = cur.prReviews ?? [];
      const same = list.find(r => r.pr === pr.number && r.sha === sha);
      if (same && (same.state === "done" || Date.now() - Date.parse(same.at) < RUNNING_STALE_MS)) throw new Skip("цей коміт уже перевірено");
      if (list.filter(r => r.pr === pr.number && r.state === "done").length >= MAX_REVIEWS_PER_PR) throw new Skip(`PR уже перевірено ${MAX_REVIEWS_PER_PR} рази`);
      if (list.filter(r => r.state === "done").length >= MAX_REVIEWS_PER_SESSION) throw new Skip("досягнуто ліміту перевірок для цього плану");
      return { ...cur, prReviews: [...list.filter(r => !(r.pr === pr.number && r.sha === sha)), entry] };
    });
  } catch (e) {
    if (e instanceof Skip) return { status: "skip", reason: e.message };
    throw e;
  }

  const finish = (patch: Partial<PrReview>) => change(familyId, s.id, cur => ({
    ...cur,
    costUsd: round6(cur.costUsd + (patch.costUsd ?? 0)),
    prReviews: (cur.prReviews ?? []).map(r => (r.pr === pr.number && r.sha === sha ? { ...r, ...patch, at: new Date().toISOString() } : r)),
  }));

  try {
    const { diff, skipped } = trimDiff(await (await github(`/pulls/${prNumber}`, "application/vnd.github.v3.diff", fetchImpl)).text());
    const task = s.devPlan!.tasks.find(t => t.id === tag.taskId) ?? null;
    const prompt = prReviewPrompt({ goal: s.devPlan!.goal, task, title: pr.title, body: pr.body ?? "", diff, skipped });
    const results = await Promise.all(AGENTS.map(async (agent): Promise<ReviewBy | Agent> => {
      try {
        const r = await ask(familyId, s.id, agent, prompt, reviewSchema, "code_review");
        return { ...r.result, by: agent, model: r.model, costUsd: r.costUsd };
      } catch (e) { console.error(`pr review ${agent} failed`, e); return agent; }
    }));
    const reviews = results.filter((r): r is ReviewBy => typeof r !== "string");
    const missed = results.filter((r): r is Agent => typeof r === "string");
    const costUsd = round6(reviews.reduce((n, r) => n + r.costUsd, 0));
    if (!reviews.length) {
      await finish({ state: "error", error: "жоден ШІ не відповів", costUsd });
      throw new Error("Жоден ШІ не відповів. Спробуйте ще раз пізніше.");
    }
    const done: Partial<PrReview> = { state: "done", reviews, missed, verdict: combinedVerdict(reviews), costUsd };
    done.commentUrl = await postComment(familyId, pr.number, reviewComment({ reviews, missed, taskId: tag.taskId }, task?.owner ?? null), fetchImpl);
    const saved = await finish(done);
    return { status: "done", review: saved.prReviews!.find(r => r.pr === pr.number && r.sha === sha)! };
  } catch (e) {
    const cur = await loadSession(familyId, s.id);
    if (cur?.prReviews?.find(r => r.pr === pr.number && r.sha === sha)?.state === "running") await finish({ state: "error", error: e instanceof Error ? e.message.slice(0, 200) : "помилка" });
    throw e;
  }
}

async function postComment(familyId: string, pr: number, body: string, fetchImpl: typeof fetch) {
  if (!getServerSecret("GITHUB_BACKLOG_TOKEN")) return undefined;
  const { text } = redactPublic(body, await privateWords(familyId));
  try {
    const res = await fetchImpl(`${API}/issues/${pr}/comments`, {
      method: "POST", headers: { ...headers(), "Content-Type": "application/json" }, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ body: text }),
    });
    if (!res.ok) { console.error(`pr review comment failed: GitHub ${res.status}`); return undefined; }
    return ((await res.json()) as { html_url?: string }).html_url;
  } catch (e) { console.error("pr review comment failed", e); return undefined; }
}

/** Open PRs of this plan (for the session page). */
export async function planPrs(s: BrainstormSession, fetchImpl: typeof fetch = fetch) {
  const tag = s.id.slice(0, 8);
  const res = await fetchImpl(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${REPO} is:pr "[plan ${tag}" in:title`)}&per_page=50`, { headers: headers(), signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const data = (await res.json()) as { items: { number: number; title: string; html_url: string; state: string; pull_request?: { merged_at: string | null } }[] };
  return data.items.filter(i => planTagOf(i.title)?.tag === tag).map(i => ({ number: i.number, title: i.title, url: i.html_url, state: i.pull_request?.merged_at ? "merged" : i.state }));
}

export interface PlanPr { number: number; taskId: string; branch: string; committedAt: string; sha: string; /** Into the main branch. */ merged: boolean }

/** Work on this plan's tasks: pull requests from this repository's own branches, except those closed without merging. */
export async function planEvidence(s: BrainstormSession, fetchImpl: typeof fetch = fetch): Promise<PlanPr[]> {
  const listed = (await planPrs(s, fetchImpl)).filter(p => p.state !== "closed" && planTagOf(p.title)?.taskId);
  const found = await Promise.all(listed.map(async (p): Promise<PlanPr | null> => {
    const pr = (await (await github(`/pulls/${p.number}`, undefined, fetchImpl)).json()) as { merged: boolean; base: { ref: string }; head: { sha: string; ref: string; repo: { full_name: string } | null } };
    if (pr.head.repo?.full_name !== REPO) return null;
    const commit = (await (await github(`/commits/${pr.head.sha}`, undefined, fetchImpl)).json()) as { commit: { committer: { date: string } | null } };
    return { number: p.number, taskId: planTagOf(p.title)!.taskId!, branch: pr.head.ref, committedAt: commit.commit.committer?.date ?? "", sha: pr.head.sha, merged: pr.merged && pr.base.ref === "main" };
  }));
  return found.filter(p => p !== null);
}

export interface RepoPr { number: number; url: string; sha: string; state: "open" | "merged" | "closed"; draft: boolean; checks: "wait" | "pass" | "fail" }

/** One pull request with its checks; null when it is not from this repository's own branch into main. */
export async function repoPr(number: number, fetchImpl: typeof fetch = fetch): Promise<RepoPr | null> {
  const pr = (await (await github(`/pulls/${number}`, undefined, fetchImpl)).json()) as { html_url: string; state: string; draft: boolean; merged: boolean; base: { ref: string }; head: { sha: string; repo: { full_name: string } | null } };
  if (pr.head.repo?.full_name !== REPO || pr.base.ref !== "main") return null;
  const base = { number, url: pr.html_url, sha: pr.head.sha, draft: pr.draft };
  if (pr.state !== "open") return { ...base, state: pr.merged ? "merged" : "closed", checks: "wait" };
  const [status, runs] = await Promise.all([
    github(`/commits/${pr.head.sha}/status`, undefined, fetchImpl).then(r => r.json()) as Promise<{ state: string; total_count: number }>,
    github(`/commits/${pr.head.sha}/check-runs?per_page=100`, undefined, fetchImpl).then(r => r.json()) as Promise<{ check_runs: { status: string; conclusion: string | null }[] }>,
  ]);
  const bad = runs.check_runs.some(c => c.status === "completed" && !["success", "neutral", "skipped"].includes(c.conclusion ?? ""));
  const going = runs.check_runs.some(c => c.status !== "completed");
  // The builds report as statuses: without any, nothing has been proven yet.
  const checks = bad || ["failure", "error"].includes(status.state) ? "fail" : going || !status.total_count || status.state !== "success" ? "wait" : "pass";
  return { ...base, state: "open", checks };
}

/** Newest pull request whose title begins with this mark, from the repository's own branches. */
export async function prByMark(mark: string, fetchImpl: typeof fetch = fetch): Promise<RepoPr | null> {
  const res = await fetchImpl(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${REPO} is:pr "${mark}" in:title`)}&sort=created&order=desc&per_page=10`, { headers: headers(), signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const { items } = (await res.json()) as { items: { number: number; title: string }[] };
  for (const item of items.filter(i => i.title.startsWith(mark))) {
    const pr = await repoPr(item.number, fetchImpl);
    if (pr) return pr;
  }
  return null;
}

/** One comment; the caller vouches that nothing private is in it. */
export async function commentPr(number: number, body: string, fetchImpl: typeof fetch = fetch) {
  const res = await fetchImpl(`${API}/issues/${number}/comments`, { method: "POST", headers: { ...headers(), "Content-Type": "application/json" }, body: JSON.stringify({ body }), signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return ((await res.json()) as { html_url: string }).html_url;
}

/** Merges exactly the commit that was checked; GitHub refuses when a newer one appeared. */
export async function mergePr(number: number, sha: string, fetchImpl: typeof fetch = fetch) {
  if (!getServerSecret("GITHUB_BACKLOG_TOKEN")) throw new Error("Немає ключа GitHub: випусти зміни на GitHub.");
  const res = await fetchImpl(`${API}/pulls/${number}/merge`, { method: "PUT", headers: { ...headers(), "Content-Type": "application/json" }, body: JSON.stringify({ sha, merge_method: "squash" }), signal: AbortSignal.timeout(30000) });
  if (res.ok) return;
  console.error(`jarvis merge refused: GitHub ${res.status}`);
  throw new Error(res.status === 409 ? "Зміни щойно оновились. Дочекайся перевірок і спробуй ще раз."
    : res.status === 405 ? "GitHub не дає випустити: є конфлікт з основною версією або незакриті перевірки. Поверни із зауваженням «онови з main»."
      : "GitHub не дозволив випустити. Відкрий PR і випусти там.");
}

/** The plan's discussion a pull request belongs to; null for a stranger's or unknown one. */
export async function planRoomOf(prNumber: number, fetchImpl: typeof fetch = fetch) {
  const pr = (await (await github(`/pulls/${prNumber}`, undefined, fetchImpl)).json()) as Pr;
  const tag = pr.head.repo?.full_name === REPO ? planTagOf(pr.title) : null;
  const found = tag && await sessionByTag(tag.tag);
  return found ? { familyId: found.familyId, room: found.s } : null;
}
