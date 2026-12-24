import "server-only";
import { createHash } from "node:crypto";
import type { StudioExport, Problem, StudioText } from "@/lib/youtube-growth/studio";
import { MAX_IMPORT_BYTES, MAX_IMPORT_FILES } from "@/lib/youtube-growth/contracts";
import { readSafeCourseZip } from "@/server/lessons/safeCourseZip";
import { GrowthAuthError } from "../auth/google";

export interface Upload { name: string; bytes: Uint8Array }
export interface Unpacked { texts: StudioText[]; sums: Map<string, string>; problems: Problem[] }

const EXPANDED_BYTES = 80 * 1024 * 1024;
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b;
const strict = new TextDecoder("utf-8", { fatal: true });

/** Everything stays in memory: no original is written anywhere, so there is none to clean up. */
export function unpack(uploads: Upload[]): Unpacked {
  if (uploads.reduce((n, u) => n + u.bytes.length, 0) > MAX_IMPORT_BYTES) throw new GrowthAuthError("too_large");
  const out: Unpacked = { texts: [], sums: new Map(), problems: [] }, files: Upload[] = [];
  let expanded = 0;
  for (const u of uploads) {
    if (!isZip(u.bytes)) { files.push(u); expanded += u.bytes.length; continue; }
    try {
      const entries = Object.entries(readSafeCourseZip(u.bytes, { compressedBytes: MAX_IMPORT_BYTES, expandedBytes: EXPANDED_BYTES - expanded, entryBytes: EXPANDED_BYTES, entries: MAX_IMPORT_FILES, processingMs: 10_000 }));
      for (const [name, bytes] of entries) { files.push({ name, bytes }); expanded += bytes.length; }
    } catch { out.problems.push({ file: u.name, code: "bad_zip" }); }
  }
  if (files.length > MAX_IMPORT_FILES || expanded > EXPANDED_BYTES) throw new GrowthAuthError("too_large");
  for (const { name, bytes } of files) {
    // An archive inside the archive is not opened.
    if (isZip(bytes) || !/\.csv$/i.test(name)) { out.problems.push({ file: name, code: "not_csv" }); continue; }
    try { out.texts.push({ name, text: strict.decode(bytes) }); } catch { out.problems.push({ file: name, code: "bad_text" }); continue; }
    out.sums.set(name, createHash("sha256").update(bytes).digest("hex"));
  }
  return out;
}

/** Of the contents and their roles: another name of the archive or a new date inside it is the same set. */
export function setChecksum(e: StudioExport, sums: ReadonlyMap<string, string>): string {
  const parts = e.files.map(f => `${f.role}:${sums.get(f.name)}`).sort();
  return createHash("sha256").update(parts.join("\n")).digest("hex");
}
