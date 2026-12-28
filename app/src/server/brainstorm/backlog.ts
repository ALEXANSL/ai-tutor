import "server-only";
import { getServerSecret } from "@/server/env";
import { forFamily } from "@/server/db/family-scope";
import { backlogPath, planJson, publicBacklogMarkdown, redactPublic, type PackPlan } from "@/lib/brainstorm-materials";
import { displayTitle, type BrainstormSession } from "@/lib/brainstorm";

/**
 * D-177: the task backlog goes to the PUBLIC repository (docs/backlog/ on main) so Claude Code and
 * Codex pick their tasks there. Only the tasks: never the discussion, Alex's comments, materials,
 * costs or models (D-169). Private bits (e-mail, phone, keys, the child's nickname) are replaced.
 * Needs GITHUB_BACKLOG_TOKEN (fine-grained, this repo only, Contents: read and write).
 */
const REPO = "ALEXANSL/ai-tutor";
const API = `https://api.github.com/repos/${REPO}/contents/`;

export function backlogConfigured() {
  return Boolean(getServerSecret("GITHUB_BACKLOG_TOKEN"));
}

export async function privateWords(familyId: string) {
  const { data, error } = await forFamily(familyId).select("child_profile", "nickname").returns<{ nickname: string | null }[]>();
  if (error || !data) throw new Error("Не вдалося перевірити приватні дані.");
  return data.map(r => r.nickname ?? "").filter(Boolean);
}

export interface BacklogPreview { markdown: string; json: string; paths: { md: string; json: string }; hidden: string[] }

export async function backlogPreview(familyId: string, s: BrainstormSession): Promise<BacklogPreview> {
  if (s.private) throw new Error("Це приватна розмова: її план не публікується. Спершу поверни її в пам’ять.");
  if (!s.devPlan) throw new Error("Спершу натисніть «Почати розробку»: беклог будується з плану.");
  const plan: PackPlan = { goal: s.devPlan.goal, tasks: s.devPlan.tasks, needsAlex: s.devPlan.needsAlex, notes: "" };
  const meta = { id: s.id, title: displayTitle(s), createdAt: s.devPlan.createdAt };
  const words = await privateWords(familyId);
  const md = redactPublic(publicBacklogMarkdown(plan, meta), words);
  const json = redactPublic(planJson(plan, meta), words);
  return { markdown: md.text, json: json.text, paths: { md: backlogPath(meta, "md"), json: backlogPath(meta, "json") }, hidden: [...new Set([...md.hidden, ...json.hidden])] };
}

async function putFile(token: string, path: string, content: string, message: string, fetchImpl: typeof fetch) {
  if (!/^docs\/backlog\/[\w.-]+\.(md|json)$/.test(path)) throw new Error("bad path");
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ai-tutor-backlog" };
  const existing = await fetchImpl(`${API}${path}?ref=main`, { headers, signal: AbortSignal.timeout(15000) });
  if (!existing.ok && existing.status !== 404) throw new Error(`GitHub ${existing.status}`);
  const sha = existing.ok ? ((await existing.json()) as { sha?: string }).sha : undefined;
  const put = await fetchImpl(`${API}${path}`, {
    method: "PUT", headers: { ...headers, "Content-Type": "application/json" }, signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ message, content: Buffer.from(content, "utf8").toString("base64"), branch: "main", ...(sha ? { sha } : {}) }),
  });
  if (!put.ok) throw new Error(`GitHub ${put.status}`);
}

/** Publishes the Markdown and JSON backlog; returns where it is. */
export async function publishBacklogFiles(familyId: string, s: BrainstormSession, fetchImpl: typeof fetch = fetch) {
  const token = getServerSecret("GITHUB_BACKLOG_TOKEN");
  if (!token) throw new Error("Публікацію ще не підключено: потрібен ключ GitHub (інструкція нижче).");
  const p = await backlogPreview(familyId, s);
  const message = `docs(backlog): plan ${s.id.slice(0, 8)}, ${s.devPlan!.tasks.length} tasks`;
  try {
    await putFile(token, p.paths.json, p.json, message, fetchImpl);
    await putFile(token, p.paths.md, p.markdown, message, fetchImpl);
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    throw new Error(m.includes("401") || m.includes("403") ? "GitHub не прийняв ключ. Перевірте GITHUB_BACKLOG_TOKEN (доступ Contents: Read and write до ai-tutor)." : "GitHub зараз не відповідає. Спробуйте ще раз за хвилину.");
  }
  return { path: p.paths.md, url: `https://github.com/${REPO}/blob/main/${p.paths.md}`, publishedAt: new Date().toISOString() };
}
