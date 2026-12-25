import "server-only";
import type { DevAgent } from "@/lib/jarvis-dev";
import { getServerSecret } from "@/server/env";

/**
 * How an order reaches a coding AI. Both services are experimental and have no idempotency key: a request is sent
 * once, and when the answer is lost the outcome is "unsure", never a silent repeat.
 * Claude: https://platform.claude.com/docs/en/api/claude-code/routines-fire (runs within the Claude subscription).
 * Gemini: Google Jules, v1alpha.
 */
export type Sent = { result: "sent"; url?: string; session?: string } | { result: "failed"; error: string } | { result: "unsure" };
const ROUTINE = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/[\w-]+\/fire$/;
const JULES = "https://jules.googleapis.com/v1alpha";
const TIMEOUT_MS = 40_000;

function claude() {
  const url = getServerSecret("CLAUDE_ROUTINE_URL"), token = getServerSecret("CLAUDE_ROUTINE_TOKEN");
  // The token goes to this one address only, whatever was pasted.
  return url && token && ROUTINE.test(url) ? { url, token } : null;
}
export const connected = (): Record<DevAgent, boolean> => ({ claude: claude() !== null, gemini: getServerSecret("JULES_API_KEY") !== null, codex: false });

const refused = (status: number) => status === 401 || status === 403 ? "ключ не підходить, онови його" : status === 404 ? "завдання-виконавця не знайдено"
  : status === 429 ? "вичерпано ліміт запусків, спробуй пізніше" : `сервіс відмовив (${status})`;

async function post(url: string, headers: Record<string, string>, body: unknown, fetchImpl: typeof fetch) {
  let res: Response;
  try { res = await fetchImpl(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" }); }
  catch { return { result: "unsure" as const }; }
  if (res.status >= 400 && res.status < 500) return { result: "failed" as const, error: refused(res.status) };
  // A server error can come after the session was made.
  if (!res.ok) return { result: "unsure" as const };
  return { result: "ok" as const, data: await res.json().catch(() => ({})) as Record<string, unknown> };
}
const link = (value: unknown, host: string) => { try { const u = new URL(String(value)); return u.protocol === "https:" && u.hostname === host ? u.href : undefined; } catch { return undefined; } };

export async function send(agent: DevAgent, title: string, text: string, fetchImpl: typeof fetch = fetch): Promise<Sent> {
  if (agent === "claude") {
    const c = claude();
    if (!c) return { result: "failed", error: "Claude Code ще не підключено" };
    const r = await post(c.url, { Authorization: `Bearer ${c.token}`, "anthropic-version": "2026-10-21" }, { text }, fetchImpl);
    return r.result === "ok" ? { result: "sent", url: link(r.data.claude_code_session_url, "claude.ai") } : r;
  }
  const key = agent === "gemini" ? getServerSecret("JULES_API_KEY") : null;
  if (!key) return { result: "failed", error: agent === "gemini" ? "Gemini (Jules) ще не підключено" : "Codex не приймає завдань із застосунку, скопіюй текст" };
  const r = await post(`${JULES}/sessions`, { "X-Goog-Api-Key": key }, {
    title, prompt: text, automationMode: "AUTO_CREATE_PR", sourceContext: { source: "sources/github/ALEXANSL/ai-tutor", githubRepoContext: { startingBranch: "main" } },
  }, fetchImpl);
  if (r.result !== "ok") return r;
  const session = /^sessions\/[\w-]+$/.exec(String(r.data.name))?.[0];
  return { result: "sent", session, url: link(r.data.url, "jules.google.com") };
}

/** Jules names its pull requests itself, so the number comes from its session. `failed`: it gave up. */
export async function julesResult(session: string, fetchImpl: typeof fetch = fetch): Promise<{ pr?: number; failed?: true }> {
  const key = getServerSecret("JULES_API_KEY");
  if (!key || !/^sessions\/[\w-]+$/.test(session)) return {};
  const res = await fetchImpl(`${JULES}/${session}`, { headers: { "X-Goog-Api-Key": key }, signal: AbortSignal.timeout(20_000), redirect: "error" });
  if (!res.ok) throw new Error(`Jules ${res.status}`);
  const data = await res.json() as { state?: string; outputs?: { pullRequest?: { url?: string } }[] };
  const url = data.outputs?.map(o => o.pullRequest?.url).find(Boolean);
  const pr = Number(/^https:\/\/github\.com\/ALEXANSL\/ai-tutor\/pull\/(\d+)$/i.exec(url ?? "")?.[1]);
  return pr ? { pr } : data.state === "FAILED" ? { failed: true } : {};
}
