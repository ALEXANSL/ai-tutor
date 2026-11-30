import { z } from "zod";

/**
 * Models (especially small Gemini models that only see the JSON Schema as text)
 * sometimes return the right content in the wrong envelope: wrapped in
 * {"result": …}, as a one-element array, as the schema's "properties" echo,
 * double-encoded as a string, inside ```json fences, or with extra root keys.
 * Each of these fails a strict schema at the root ("Поля: result") although
 * the paid content is usable. This tries such envelopes without any new call.
 * Content is never invented: only the envelope is removed and unknown root
 * keys are dropped; the schema still validates every field.
 */
const WRAPPERS = ["result", "data", "output", "response", "json", "note", "sourceNote", "answer", "content", "properties"];
const MAX_CANDIDATES = 40;

function parseText(value: string): unknown {
  const trimmed = value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try { return JSON.parse(trimmed); } catch { return undefined; }
}
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function shapeKeys(schema: z.ZodType): string[] | null {
  const shape = (schema as unknown as { shape?: Record<string, unknown> }).shape;
  return shape && typeof shape === "object" ? Object.keys(shape) : null;
}

function candidates(value: unknown, keys: string[] | null): unknown[] {
  const out: unknown[] = [];
  const seen = new Set<unknown>();
  const queue: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  while (queue.length && out.length < MAX_CANDIDATES) {
    const { value: item, depth } = queue.shift()!;
    if (item === undefined || seen.has(item)) continue;
    if (item !== null && typeof item === "object") seen.add(item);
    out.push(item);
    if (depth >= 3) continue;
    const next = (child: unknown) => queue.push({ value: child, depth: depth + 1 });
    if (typeof item === "string") { const parsed = parseText(item); if (parsed !== undefined) next(parsed); continue; }
    if (Array.isArray(item)) { if (item.length === 1) next(item[0]); continue; }
    if (!isObject(item)) continue;
    if (keys) {
      const known = Object.fromEntries(Object.entries(item).filter(([key]) => keys.includes(key)));
      if (Object.keys(known).length && Object.keys(known).length < Object.keys(item).length) next(known);
    }
    for (const key of WRAPPERS) if (Object.hasOwn(item, key) && !(keys?.includes(key))) next(item[key]);
    const entries = Object.entries(item);
    if (entries.length === 1 && !(keys?.includes(entries[0]![0]))) next(entries[0]![1]);
  }
  return out;
}

export type StructuredRepair<T> = { success: true; data: T; repaired: boolean } | { success: false; error: z.ZodError };

/** First exact parse wins; envelope repairs are tried only after it fails. */
export function parseStructuredOutput<S extends z.ZodType>(schema: S, value: unknown, merge?: (items: unknown[]) => unknown): StructuredRepair<z.infer<S>> {
  const direct = schema.safeParse(value);
  if (direct.success) return { success: true, data: direct.data, repaired: false };
  const keys = shapeKeys(schema);
  const all = candidates(value, keys);
  for (const candidate of all.slice(1)) {
    const checked = schema.safeParse(candidate);
    if (checked.success) return { success: true, data: checked.data, repaired: true };
  }
  if (merge) {
    for (const candidate of all) {
      if (!Array.isArray(candidate) || candidate.length < 2) continue;
      const parts = candidate.map(item => candidates(item, keys).find(option => isObject(option) && (!keys || keys.some(key => Object.hasOwn(option, key))))).filter(isObject);
      if (parts.length !== candidate.length) continue;
      const merged = merge(parts.map(part => keys ? Object.fromEntries(Object.entries(part).filter(([key]) => keys.includes(key))) : part));
      const checked = schema.safeParse(merged);
      if (checked.success) return { success: true, data: checked.data, repaired: true };
    }
  }
  return { success: false, error: direct.error };
}

/** Safe diagnostic paths: a root problem names its kind instead of a bare "result". */
export function structuredIssuePaths(error: z.ZodError, maxLength = 400): string[] {
  return error.issues.slice(0, 8).map(issue => {
    const path = issue.path.map(value => String(value).replace(/[^a-zA-Z0-9_]/g, "").slice(0, 40)).filter(Boolean).join(".").slice(0, maxLength);
    if (path) return path;
    const extra = issue.code === "unrecognized_keys" ? (issue as { keys?: string[] }).keys?.slice(0, 3).map(key => key.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 30)).filter(Boolean).join("_") : "";
    return ("result_" + issue.code + (extra ? "_" + extra : "")).slice(0, maxLength);
  });
}
