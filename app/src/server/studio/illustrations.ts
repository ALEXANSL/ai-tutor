import "server-only";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { StudioIllustration, StudioProject } from "@/lib/studio";
import { STUDIO_MAX_BLOCKS, studioPublicationVisible } from "@/lib/studio";
import { forFamily } from "@/server/db/family-scope";
import { readStudioProject, saveStudioProject } from "./store";
const BUCKET = "course_assets";
export const illustrationTargetSchema = z.object({ id: z.string().uuid(), revision: z.number().int().nonnegative(), lessonIndex: z.number().int().nonnegative(), blockIndex: z.number().int().min(0).max(STUDIO_MAX_BLOCKS - 1) });
export type IllustrationTarget = z.infer<typeof illustrationTargetSchema>;
export interface CommonsPicture { pageId: number; title: string; url: string; sourceUrl: string; credit: string; license: string; }
const plain = (value: unknown, max = 300) => typeof value === "string" ? value.replace(/<[^>]*>/g, "").replace(/&(?:quot|amp|lt|gt);/g, code => ({ "&quot;": '"', "&amp;": "&", "&lt;": "<", "&gt;": ">" })[code]!).trim().slice(0, max) : "";
export function commonsImageUrl(raw: string) {
  const url = new URL(raw);
  if (url.protocol !== "https:" || !["upload.wikimedia.org", "thumb.wikimedia.org"].includes(url.hostname) || url.port || url.username || url.password || !url.pathname.startsWith("/wikipedia/commons/")) throw new Error("Недозволене джерело зображення.");
  return url.href;
}
const USER_AGENT = { "User-Agent": "AITutor/1.0 (educational illustration search)" };
/** Wikimedia serves only its standard widths (500, 960, 1280, 1920…): 1000 answered «400» to every download,
 * so real photos never reached the slides and an AI picture stood in for them (found 2026-12-30). */
const THUMB_WIDTH = "1280";
const BUSY = /"error":\s*\{\s*"code":\s*"(?:cirrussearch-[\w-]*|ratelimited|maxlag|readonly|internal_api_error[\w-]*)"/;
/** Waits (seconds) before the next tries after «too many requests» or a server failure. */
const WAITS = [2, 5, 10];
/** Wikimedia refuses bursts, and three slides looked for photos at the same moment: famous objects
 * (Ishtar Gate) then «had no photo» and an AI picture came instead. Requests now go one after another. */
let line: Promise<unknown> = Promise.resolve();
/** After a refusal that outlived every wait the next requests give up at once, so a step ends in time. */
let refusedUntil = 0;
function wikimedia(url: string | URL, init: RequestInit & { timeout: number }): Promise<Response> {
  const { timeout, ...rest } = init;
  const get = () => fetch(url, { ...rest, signal: AbortSignal.timeout(timeout), headers: USER_AGENT });
  const refused = (response: Response) => response.status === 429 || response.status >= 500;
  // «Search is currently too busy» comes with status 200: read as «nothing found», it left famous objects without a photo.
  const failed = async (response: Response) => refused(response) || (/json/i.test(response.headers.get("content-type") ?? "") && BUSY.test(await response.clone().text()));
  const run = async () => {
    let response = await get();
    for (const wait of Date.now() < refusedUntil ? [] : WAITS) {
      if (!await failed(response)) return response;
      await new Promise(resolve => setTimeout(resolve, Math.min(15, Math.max(wait, Number(response.headers.get("retry-after")) || 0)) * 1000));
      response = await get();
    }
    if (refused(response)) refusedUntil = Date.now() + 30_000;
    else if (await failed(response)) throw new Error("Пошук зображень зараз перевантажений.");
    return response;
  };
  const answer = line.then(run, run);
  line = answer.catch(() => undefined);
  return answer;
}
/** The main picture of the object's article in the English Wikipedia, if it is a free file on Commons. */
export async function articlePicture(query: string): Promise<CommonsPicture | undefined> {
  const url = new URL("https://en.wikipedia.org/w/api.php");
  url.search = new URLSearchParams({ action: "query", format: "json", prop: "pageimages", piprop: "name", pilicense: "free", redirects: "1", titles: query }).toString();
  const response = await wikimedia(url, { timeout: 8000, cache: "no-store" });
  if (!response.ok) return undefined;
  const page = Object.values((await response.json()).query?.pages ?? {})[0] as { pageimage?: string } | undefined;
  return page?.pageimage ? (await commonsPictures(query, undefined, page.pageimage))[0] : undefined;
}
/** Files that need no search: the Commons category of the object and the pictures of its Wikipedia article. */
export async function objectPictures(query: string): Promise<CommonsPicture[]> {
  const lists = await Promise.allSettled([
    pictureList("commons", { generator: "categorymembers", gcmtitle: `Category:${query}`, gcmtype: "file", gcmlimit: "30" }),
    pictureList("en", { generator: "images", titles: query, redirects: "1", gimlimit: "30" }),
  ]);
  return lists.flatMap(list => list.status === "fulfilled" ? list.value : []);
}
export async function commonsPictures(query: string, pageId?: number, file?: string): Promise<CommonsPicture[]> {
  return pictureList("commons", file ? { titles: `File:${file}` } : pageId ? { pageids: String(pageId) } : { generator: "search", gsrsearch: `filetype:bitmap ${query}`, gsrnamespace: "6", gsrlimit: "20" });
}
async function pictureList(site: "commons" | "en", which: Record<string, string>): Promise<CommonsPicture[]> {
  const url = new URL(site === "commons" ? "https://commons.wikimedia.org/w/api.php" : "https://en.wikipedia.org/w/api.php");
  url.search = new URLSearchParams({ action: "query", format: "json", prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: THUMB_WIDTH, ...which }).toString();
  const response = await wikimedia(url, { timeout: 12000, cache: "no-store" });
  if (!response.ok) throw new Error("Пошук зображень тимчасово недоступний. Можна завантажити власне фото.");
  const data = await response.json();
  // The answer is keyed by page number; `index` is the place in the search results.
  const pages = Object.values(data.query?.pages ?? {}) as { index?: number }[];
  return pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap((raw) => {
    const page = raw as { pageid: number; title: string; imageinfo?: { thumburl?: string; url: string; descriptionurl: string; extmetadata?: Record<string, { value?: string }> }[] };
    const info = page.imageinfo?.[0]; if (!info) return [];
    const license = plain(info.extmetadata?.LicenseShortName?.value);
    if (!license || !info.descriptionurl?.startsWith("https://commons.wikimedia.org/wiki/")) return [];
    try { return [{ pageId: page.pageid ?? 0, title: plain(page.title.replace(/^File:/, "")), url: commonsImageUrl(info.thumburl ?? info.url), sourceUrl: info.descriptionurl, credit: plain(info.extmetadata?.Artist?.value), license }]; } catch { return []; }
  });
}
export async function editableIllustrationProject(familyId: string, target: IllustrationTarget): Promise<StudioProject> {
  const project = await readStudioProject(familyId, target.id);
  if (!project || project.revision !== target.revision || !["ready", "needs_changes", "published", "withdrawn"].includes(project.state) || !project.units[target.lessonIndex]?.content.blocks[target.blockIndex]) throw new Error("Онови урок перед зміною ілюстрацій. Підготовка має завершитися.");
  return project;
}
export async function normaliseIllustration(bytes: Uint8Array): Promise<Buffer> {
  if (!bytes.byteLength || bytes.byteLength > 8 * 1024 * 1024) throw new Error("Зображення завелике.");
  const image = sharp(bytes, { limitInputPixels: 40000000, failOn: "error" });
  const meta = await image.metadata();
  if (!["png", "jpeg", "webp"].includes(meta.format ?? "") || (meta.pages ?? 1) > 1) throw new Error("Обери звичайне PNG, JPEG або WebP зображення.");
  return image.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
}
export async function saveIllustration(familyId: string, target: IllustrationTarget, bytes: Uint8Array, metadata: Pick<StudioIllustration, "title" | "caption" | "credit" | "license" | "sourceUrl">) {
  const project = await editableIllustrationProject(familyId, target);
  const existing = project.units[target.lessonIndex]!.illustrations ?? [];
  if (existing.length >= 8) throw new Error("До уроку можна додати 8 ілюстрацій. Спочатку прибери зайву.");
  const image = await normaliseIllustration(bytes);
  const digest = createHash("sha256").update(image).digest("hex");
  const storagePath = `studio-images/${familyId}/${target.id}/${digest}.jpg`;
  const uploaded = await forFamily(familyId).client.storage.from(BUCKET).upload(storagePath, image, { contentType: "image/jpeg", upsert: true });
  if (uploaded.error) throw new Error("Не вдалося зберегти зображення. Урок не змінено.");
  const illustration: StudioIllustration = { ...metadata, id: digest.slice(0, 24), blockIndex: target.blockIndex, storagePath, byteSize: image.length };
  if (existing.some(item => item.id === illustration.id && item.blockIndex === target.blockIndex)) throw new Error("Це зображення вже додане до цього блоку.");
  const units = [...project.units]; units[target.lessonIndex] = { ...units[target.lessonIndex]!, illustrations: [...existing, illustration] };
  await saveIllustrationChanges(familyId, target.id, project, units);
}
export async function saveIllustrationChanges(familyId: string, id: string, project: StudioProject, units: StudioProject["units"]) {
  await saveStudioProject(familyId, id, project, { units, ...(project.state === "published" || project.state === "withdrawn" ? { state: "ready" as const } : {}), publicationRevision: !!project.publication, childAccess: studioPublicationVisible(project) ? "enabled" : "disabled" });
}
export async function downloadCommonsPicture(url: string): Promise<Uint8Array> {
  const response = await wikimedia(commonsImageUrl(url), { timeout: 15000, redirect: "error" });
  if (!response.ok || !/^image\/(jpeg|png|webp)(;|$)/i.test(response.headers.get("content-type") ?? "") || Number(response.headers.get("content-length")) > 8 * 1024 * 1024) throw new Error("Не вдалося отримати зображення. Обери інше.");
  const reader = response.body?.getReader(); if (!reader) throw new Error("Зображення порожнє.");
  const chunks: Uint8Array[] = []; let total = 0;
  try { while (true) { const part = await reader.read(); if (part.done) break; total += part.value.length; if (total > 8 * 1024 * 1024) throw new Error("Зображення завелике."); chunks.push(part.value); } } finally { await reader.cancel(); }
  return Buffer.concat(chunks);
}
