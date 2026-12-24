import type { GrowthError } from "@/lib/youtube-growth/contracts";

export type Answer<T> = { ok: true; data: T } | { ok: false; message: string; code?: GrowthError["code"] };
/** An answer that is not ours (a page of the hosting, no network) must never look like a success. */
export async function ask<T>(path: string, init?: RequestInit): Promise<Answer<T>> {
  try {
    const res = await fetch(`/api/parent/youtube-growth/${path}`, init);
    if (res.status === 413) return { ok: false, message: "Файл завеликий: разом можна до 4 МБ." };
    const body = await res.json() as { data?: T; error?: GrowthError };
    if (res.ok && body.data !== undefined) return { ok: true, data: body.data };
    return { ok: false, message: body.error?.message ?? "Застосунок не відповів.", code: body.error?.code };
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    return { ok: false, message: "Немає зв’язку із застосунком." };
  }
}
