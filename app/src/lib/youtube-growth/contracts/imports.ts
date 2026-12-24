import { z } from "zod";
import { periodSchema } from "./period";
import { channelIdSchema, kindSchema, reportSchema, videoIdSchema } from "./report";

/** Vercel takes no request above 4.5 MB. Studio cuts an export at 500 videos, which is far below. */
export const MAX_IMPORT_BYTES = 4 * 1024 * 1024;
export const MAX_IMPORT_FILES = 10;

const roleSchema = z.enum(["table", "chart", "days"]);
export const importProblemSchema = z.strictObject({
  file: z.string(), line: z.int().positive().optional(), detail: z.string().optional(),
  code: z.enum(["bad_zip", "not_csv", "bad_text", "too_many_rows", "empty", "unknown_file", "no_numbers", "same_role", "same_column", "long_row", "bad_video", "bad_date", "bad_number", "same_row"]),
});
export type ImportProblem = z.infer<typeof importProblemSchema>;

/** What the files say, before anything is stored. The levels stand side by side and are never added up. */
export const importSummarySchema = z.strictObject({
  files: z.array(z.strictObject({ name: z.string(), role: roleSchema, rows: z.int(), unknownColumns: z.array(z.string()) })),
  /** Views on each level, so that a difference between them is seen. */
  views: z.strictObject({ total: z.number().nullable(), videos: z.number().nullable(), days: z.number().nullable() }),
  videos: z.int().nonnegative(), knownVideos: z.int().nonnegative(),
  /** Videos this app did not upload. The first ones only. */
  unknownVideos: z.array(z.strictObject({ videoId: videoIdSchema, title: z.string() })).max(20),
  firstDay: z.iso.date().nullable(), lastDay: z.iso.date().nullable(),
});
export type ImportSummary = z.infer<typeof importSummarySchema>;

const changeSchema = z.strictObject({ profile: z.string(), added: z.int(), removed: z.int(), changed: z.int() });
export const importPreviewSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("rejected"), problems: z.array(importProblemSchema).min(1) }),
  /** The files alone don't answer it. The parent sends the same files again with the answers. */
  z.strictObject({ state: z.literal("question"), needs: z.array(z.enum(["period", "channel"])).min(1), suggested: periodSchema.nullable(), summary: importSummarySchema }),
  /** The same files are already on screen for these dates. */
  z.strictObject({ state: z.literal("unchanged"), period: periodSchema, revision: z.int().positive(), importedAt: z.iso.datetime() }),
  z.strictObject({
    state: z.literal("ready"), batchId: z.uuid(), until: z.iso.datetime(), period: periodSchema, summary: importSummarySchema,
    coverage: z.strictObject({ from: z.iso.date(), to: z.iso.date(), missingDays: z.array(z.iso.date()) }), complete: z.boolean(), manualMatch: z.boolean(), cut: z.boolean(),
    /** The revision this one would replace; 0 when there is none for these dates. */
    expected: z.int().nonnegative(), changes: z.array(changeSchema),
  }),
]);
export type ImportPreview = z.infer<typeof importPreviewSchema>;

export const importCommitInput = z.strictObject({ batchId: z.uuid(), expected: z.int().nonnegative() });
export const importReceiptSchema = z.strictObject({ result: z.enum(["committed", "unchanged"]), batchId: z.uuid(), revision: z.int().positive() });
export type ImportReceipt = z.infer<typeof importReceiptSchema>;

export const importListSchema = z.array(z.strictObject({ id: z.uuid(), period: periodSchema, revision: z.int().positive(), importedAt: z.iso.datetime() }));
export type ImportList = z.infer<typeof importListSchema>;

/** One imported set. Its reports keep their own source, dates and gaps, next to the live ones but never mixed with them. */
export const studioViewSchema = z.strictObject({
  kind: kindSchema, channelId: channelIdSchema, id: z.uuid(), period: periodSchema, reports: z.array(reportSchema).min(1).max(4),
  titles: z.record(z.string(), z.string()),
}).superRefine((v, ctx) => {
  for (const r of v.reports) if (r.source !== "studio" || r.kind !== v.kind || r.channelId !== v.channelId) ctx.addIssue({ code: "custom", message: "report of another source or channel" });
});
export type StudioView = z.infer<typeof studioViewSchema>;
