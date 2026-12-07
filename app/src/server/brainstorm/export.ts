import "server-only";
import { getServerSecret } from "@/server/env";
import { exportPath, sessionMarkdown, type BrainstormSession } from "@/lib/brainstorm";

/**
 * D-152: brainstorm transcripts go to the repository (`docs/brainstorm/`, branch main), so Claude Code
 * and Codex read what the three AIs and Alex agreed. Needs GITHUB_BRAINSTORM_TOKEN (fine-grained,
 * Contents: read and write, this repo only). Without it nothing is sent and the page offers a download.
 * Docs-only commits do not redeploy the app (`ignoreCommand` in vercel.json).
 */
const REPO = "ALEXANSL/ai-tutor";
const API = `https://api.github.com/repos/${REPO}/contents/`;

export function githubExportConfigured() {
  return Boolean(getServerSecret("GITHUB_BRAINSTORM_TOKEN"));
}

export type ExportResult = { status: "ok"; path: string; url: string } | { status: "off" } | { status: "error"; message: string };

export async function exportToGithub(s: BrainstormSession, fetchImpl: typeof fetch = fetch): Promise<ExportResult> {
  return exportFile(exportPath(s), sessionMarkdown(s), `docs(brainstorm): ${s.state} after round ${s.round} — ${(s.question.split("\n")[0] ?? "").slice(0, 60)}`, fetchImpl);
}

/** Creates or updates one file under docs/brainstorm/ on main. */
export async function exportFile(path: string, markdown: string, message: string, fetchImpl: typeof fetch = fetch): Promise<ExportResult> {
  const token = getServerSecret("GITHUB_BRAINSTORM_TOKEN");
  if (!token) return { status: "off" };
  if (!/^docs\/brainstorm\/[\w.-]+\.md$/.test(path)) return { status: "error", message: "bad path" };
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ai-tutor-brainstorm" };
  try {
    const existing = await fetchImpl(`${API}${path}?ref=main`, { headers, signal: AbortSignal.timeout(15000) });
    const sha = existing.ok ? ((await existing.json()) as { sha?: string }).sha : undefined;
    if (!existing.ok && existing.status !== 404) return { status: "error", message: `GitHub ${existing.status}` };
    const put = await fetchImpl(`${API}${path}`, {
      method: "PUT", headers: { ...headers, "Content-Type": "application/json" }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ message, content: Buffer.from(markdown, "utf8").toString("base64"), branch: "main", ...(sha ? { sha } : {}) }),
    });
    if (!put.ok) return { status: "error", message: `GitHub ${put.status}` };
    return { status: "ok", path, url: `https://github.com/${REPO}/blob/main/${path}` };
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message.slice(0, 120) : "network" };
  }
}
