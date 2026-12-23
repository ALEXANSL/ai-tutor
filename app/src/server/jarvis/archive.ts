import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { readAssignment } from "./assignment";

// One spelling per UUID: the database ignores letter case, but archive keys and digests do not.
const uuid = z.uuid().toLowerCase();
const scope = z.strictObject({ familyId: uuid, caseId: uuid });
type Scope = z.infer<typeof scope>;
const receipt = scope.extend({ version: z.int().positive(), digest: z.string().regex(/^[a-f0-9]{64}$/) });
type Receipt = z.infer<typeof receipt>;
const digest = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const file = "tasks.json";
const schema = "jarvis.assignment/1";
const maxBytes = 4 * 1024 * 1024;
const key = (r: Receipt) => [r.familyId, r.caseId, r.version, "jarvis.assignment-v1.json"].join("/");

// The adapter must resolve a private destination per family, enforce a 4 MiB
// read limit and use a *single* reserved file ID per key across all retries.
export interface PrivateArchive {
  get(key: string): Promise<string | null>;
  createIfAbsent(key: string, text: string): Promise<void>;
}
export class ArchiveUnavailable extends Error {
  constructor(readonly reason: "access" | "quota" | "network") { super(reason); }
}

async function replay(raw: unknown) {
  const state = await readAssignment({
    read: async () => raw,
    commit: async () => { throw Error("read_only"); },
  });
  if (!state.version) throw Error("empty_assignment");
  return state;
}

// Input comes from the trusted family-scoped jobs row. Keep the receipt and
// exact bytes together in private storage before dispatching any work.
export async function prepareArchive(owner: Scope, raw: unknown) {
  const identity = scope.parse(owner);
  const { version, events } = await replay(raw);
  const tasks = JSON.stringify({ version, events });
  const manifest = { schema, ...identity, version, file, sha256: digest(tasks) };
  const text = JSON.stringify({ manifest, [file]: tasks });
  // Escaped control characters can outgrow the limit that every restore enforces.
  if (Buffer.byteLength(text) > maxBytes) throw Error("archive_too_large");
  return { receipt: { ...identity, version, digest: digest(text) }, text };
}

type Packet = Awaited<ReturnType<typeof prepareArchive>>;

// Trusted receipt comes from the local checkpoint, never from the downloaded file.
// Restore is a preview only. It cannot append events or resume work.
export async function previewArchive(owner: Scope, trusted: Receipt, text: string) {
  const target = scope.parse(owner);
  const r = receipt.parse(trusted);
  if (r.familyId !== target.familyId || r.caseId !== target.caseId) throw Error("wrong_scope");
  if (Buffer.byteLength(text) > maxBytes || digest(text) !== r.digest) throw Error("checksum");
  const bundle = z.strictObject({
    manifest: z.strictObject({
      schema: z.literal(schema), familyId: z.literal(target.familyId), caseId: z.literal(target.caseId),
      version: z.literal(r.version), file: z.literal(file), sha256: z.string(),
    }),
    [file]: z.string(),
  }).parse(JSON.parse(text));
  if (digest(bundle[file]) !== bundle.manifest.sha256) throw Error("file_checksum");
  const restored = await replay(JSON.parse(bundle[file]));
  if (restored.version !== r.version) throw Error("wrong_version");
  return restored;
}

export async function archiveAttempt(owner: Scope, input: Packet, drive: PrivateArchive) {
  let packet: Packet;
  try {
    packet = { text: input.text, receipt: receipt.parse(input.receipt) };
    await previewArchive(owner, packet.receipt, packet.text);
  } catch { return { status: "blocked", reason: "invalid_checkpoint" } as const; }
  const path = key(packet.receipt);
  try {
    let remote = await drive.get(path);
    if (remote === null) {
      await drive.createIfAbsent(path, packet.text);
      remote = await drive.get(path);
    }
    if (remote === null) return { status: "pending", reason: "not_visible" } as const;
    if (digest(remote) !== packet.receipt.digest) return { status: "blocked", reason: "checksum" } as const;
    return { status: "verified", version: packet.receipt.version } as const;
  } catch (error) {
    if (error instanceof ArchiveUnavailable) return { status: "pending", reason: error.reason } as const;
    throw error;
  }
}
