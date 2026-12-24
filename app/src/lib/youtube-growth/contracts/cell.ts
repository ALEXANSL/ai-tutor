import { z } from "zod";

const value = z.number();
/**
 * One reported number, or the reason there is none. A gap can't carry a value, so it can't turn into a zero,
 * and a real zero has a state of its own.
 */
export const cellSchema = z.discriminatedUnion("quality", [
  z.strictObject({ quality: z.literal("available"), value: value.refine(v => v !== 0, "a zero must be marked zero") }),
  z.strictObject({ quality: z.literal("zero"), value: z.literal(0) }),
  /** Counted over only a part of the requested period. */
  z.strictObject({ quality: z.literal("partial"), value }),
  /** Past the date by which it had to be read again. */
  z.strictObject({ quality: z.literal("stale"), value }),
  z.strictObject({ quality: z.literal("missing"), value: z.null() }),
  /** Only when the source itself says that it hides the number. */
  z.strictObject({ quality: z.literal("suppressed"), value: z.null(), signal: z.string().min(1).max(200) }),
  z.strictObject({ quality: z.literal("pending"), value: z.null() }),
  z.strictObject({ quality: z.literal("unsupported"), value: z.null() }),
  z.strictObject({ quality: z.literal("forbidden"), value: z.null() }),
]);
export type Cell = z.infer<typeof cellSchema>;
export type Quality = Cell["quality"];

/** The only way from a raw source value to a cell: empty is missing, never 0. */
export function readCell(raw: number | null | undefined, partial = false): Cell {
  if (raw === null || raw === undefined) return { quality: "missing", value: null };
  if (partial) return { quality: "partial", value: raw };
  return raw === 0 ? { quality: "zero", value: 0 } : { quality: "available", value: raw };
}
