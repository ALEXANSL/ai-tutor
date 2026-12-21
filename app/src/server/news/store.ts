import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { documentId } from "@/server/audiobooks/store";
import type { IssueReel } from "./reel";
import type { ReelLang } from "@/lib/news-reel";
import type { DroppedNews, NewsCandidate, NewsFinal, NewsIssueState, NewsWeek, VerifiedNews } from "@/lib/ai-news";

/** D-237: one weekly AI news issue (a jobs row; its narrated deck is a separate presentation row). */
export const NEWS_ISSUE = "news.issue";
export const NEWS_SETTINGS = "news.settings";

export interface NewsIssue {
  version: 1;
  week: NewsWeek;
  title: string;
  state: NewsIssueState;
  createdAt: string;
  updatedAt: string;
  /** «Зробити випуск зараз» (not the Monday run). */
  manual?: boolean;
  /** A step is running since this time (the supervisor leaves it alone for a few minutes). */
  stepAt?: string;
  /** D-237 (2026-12-21): the news search running in OpenAI background mode (id, started at). */
  gatherCall?: { id: string; at: string };
  candidates?: NewsCandidate[];
  searchNotes?: string;
  /** How many candidates were checked against their source pages so far. */
  checked?: number;
  verified: VerifiedNews[];
  dropped: DroppedNews[];
  deckId?: string;
  /** When the deck was (re)queued, to report a deck that never gets ready. */
  deckAt?: string;
  /** Failed steps in a row (a provider down, no money); after a few the issue stops with the reason. */
  failures?: number;
  final?: NewsFinal & { at: string; model: string; round: number };
  /** The deck was written again once after the final check found problems. */
  remade?: boolean;
  /** How many times the deck was rewritten after a failed final check. */
  remakes?: number;
  videoId?: string;
  /** D-250: the vertical videos with the presenter, per language (Ukrainian and English). */
  reels?: Partial<Record<ReelLang, IssueReel>>;
  /** D-250: Alex pressed «Опублікувати» on the finished videos (while the format is new). */
  approvedAt?: string;
  /** D-250: when the render last started or moved on (the step lock rewrites updatedAt, so it can't be used). */
  renderAt?: string;
  /** YouTube refused the upload (channel limit or API quota): the next try waits until this time. */
  uploadAfter?: string;
  error?: string;
  costUsd: number;
  models?: Record<string, string>;
}
export interface NewsSettings { enabled: boolean; at: string; /** D-250: publish finished videos without waiting for «Опублікувати». */ autoPublish?: boolean }

export const newsIssueId = (family: string, week: NewsWeek) => documentId(JSON.stringify([NEWS_ISSUE, family, week.start, week.end]));
const settingsId = (family: string) => documentId(JSON.stringify([NEWS_SETTINGS, family]));

export async function readNewsIssue(family: string, id: string): Promise<NewsIssue | null> {
  const { data, error } = await forFamily(family).select("jobs", "payload").eq("id", id).eq("type", NEWS_ISSUE).maybeSingle<{ payload: NewsIssue }>();
  if (error) throw new Error("Не вдалося прочитати випуск новин.");
  return data?.payload?.version === 1 ? data.payload : null;
}

/** Creates the issue once (the same week twice is the same row); returns false when it already exists. */
export async function createNewsIssue(family: string, id: string, issue: NewsIssue): Promise<boolean> {
  const { error } = await forFamily(family).insert("jobs", { id, type: NEWS_ISSUE, status: "done", payload: issue });
  if (error && error.code !== "23505") throw new Error("Не вдалося створити випуск новин.");
  return !error;
}

export async function saveNewsIssue(family: string, id: string, issue: NewsIssue, patch: Partial<NewsIssue>): Promise<NewsIssue> {
  const next: NewsIssue = { ...issue, ...patch, updatedAt: new Date().toISOString() };
  const { error } = await forFamily(family).update("jobs", { payload: next }).eq("id", id).eq("type", NEWS_ISSUE);
  if (error) throw new Error("Не вдалося зберегти випуск новин.");
  return next;
}

export async function listNewsIssues(family: string, limit = 8): Promise<(NewsIssue & { id: string })[]> {
  const { data, error } = await forFamily(family).select("jobs", "id,payload").eq("type", NEWS_ISSUE).order("created_at", { ascending: false }).limit(limit)
    .returns<{ id: string; payload: NewsIssue }[]>();
  if (error) return [];
  return (data ?? []).filter(r => r.payload?.version === 1).map(r => ({ ...r.payload, id: r.id }));
}

export async function readNewsSettings(family: string): Promise<NewsSettings> {
  const { data } = await forFamily(family).select("jobs", "payload").eq("id", settingsId(family)).eq("type", NEWS_SETTINGS).maybeSingle<{ payload: NewsSettings }>();
  return { enabled: data?.payload?.enabled === true, at: data?.payload?.at ?? "", autoPublish: data?.payload?.autoPublish === true };
}

export async function saveNewsSettings(family: string, enabled: boolean, autoPublish?: boolean) {
  const keep = autoPublish ?? (await readNewsSettings(family)).autoPublish;
  const { error } = await forFamily(family).upsert("jobs", { id: settingsId(family), type: NEWS_SETTINGS, status: "done", payload: { enabled, at: new Date().toISOString(), ...(keep ? { autoPublish: true } : {}) } }, "id");
  if (error) throw new Error("Не вдалося зберегти налаштування новин.");
}

/** True while a news issue of the family waits to go on the channel: it goes before other Shorts (Alex 2026-12-21). */
export async function newsUploadWaiting(family: string): Promise<boolean> {
  const { data, error } = await forFamily(family).select("jobs", "id").eq("type", NEWS_ISSUE).eq("payload->>state", "uploading")
    // Only issues the supervisor still drives (it looks back 14 days), so an abandoned one never holds Shorts forever.
    .gte("created_at", new Date(Date.now() - 14 * 24 * 3600_000).toISOString()).limit(1);
  if (error) return false;
  return (data ?? []).length > 0;
}
