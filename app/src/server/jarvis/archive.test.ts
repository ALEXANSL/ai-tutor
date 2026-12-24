import { createHash, randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { archiveAttempt, ArchiveUnavailable, prepareArchive, previewArchive, type PrivateArchive } from "./archive";

const owner = { familyId: randomUUID(), caseId: randomUUID() };
const raw = { version: 1, events: [{
  seq: 1, actor: "parent", at: "2026-12-23T14:00:00.000Z",
  command: { kind: "create", requestId: randomUUID(), expected: 0, instruction: "Звірити вправу №3" },
}] };
function fake() {
  const files = new Map<string, string>();
  const drive: PrivateArchive = {
    get: async path => files.get(path) ?? null,
    createIfAbsent: async (path, text) => { if (!files.has(path)) files.set(path, text); },
  };
  return { drive, files };
}
it("restores the isolated case and rejects a copied checkpoint in another scope", async () => {
  const p = await prepareArchive(owner, raw);
  const result = await previewArchive(owner, p.receipt, p.text);
  expect(result.events).toEqual(raw.events);
  expect(result.state.instruction).toBe(raw.events[0]!.command.instruction);
  for (const field of ["familyId", "caseId"]) {
    const other = { ...owner, [field]: randomUUID() };
    await expect(previewArchive(other, p.receipt, p.text)).rejects.toThrow("wrong_scope");
    const { drive, files } = fake();
    expect((await archiveAttempt(other, p, drive)).status).toBe("blocked");
    expect(files.size).toBe(0);
  }
});
it.each(["access", "quota", "network"] as const)("retries after %s without losing the original", async reason => {
  const p = await prepareArchive(owner, raw);
  const { drive } = fake();
  vi.spyOn(drive, "get").mockRejectedValueOnce(new ArchiveUnavailable(reason));
  expect(await archiveAttempt(owner, p, drive)).toEqual({ status: "pending", reason });
  expect((await archiveAttempt(owner, p, drive)).status).toBe("verified");
  expect(p).toEqual(await prepareArchive(owner, raw));
});
it("reconciles a lost write response before another upload", async () => {
  const p = await prepareArchive(owner, raw);
  const { drive, files } = fake();
  const write = vi.spyOn(drive, "createIfAbsent").mockImplementationOnce(async (path, text) => {
    files.set(path, text);
    throw new ArchiveUnavailable("network");
  });
  expect((await archiveAttempt(owner, p, drive)).status).toBe("pending");
  expect((await archiveAttempt(owner, p, drive)).status).toBe("verified");
  expect(write).toHaveBeenCalledOnce();
});
it("parallel attempts converge on one immutable file and never overwrite a mismatch", async () => {
  const p = await prepareArchive(owner, raw);
  const { drive, files } = fake();
  const pair = await Promise.all([archiveAttempt(owner, p, drive), archiveAttempt(owner, p, drive)]);
  expect(pair.map(r => r.status)).toEqual(["verified", "verified"]);
  expect(files.size).toBe(1);
  const path = [...files.keys()][0]!;
  files.set(path, "corrupt");
  expect(await archiveAttempt(owner, p, drive)).toEqual({ status: "blocked", reason: "checksum" });
  expect(files.get(path)).toBe("corrupt");
  await expect(previewArchive(owner, p.receipt, "corrupt")).rejects.toThrow("checksum");
});
it("never confirms until read-back and rejects malformed source history", async () => {
  const p = await prepareArchive(owner, raw);
  const { drive } = fake();
  vi.spyOn(drive, "get").mockResolvedValue(null);
  expect(await archiveAttempt(owner, p, drive)).toEqual({ status: "pending", reason: "not_visible" });
  await expect(prepareArchive(owner, { ...raw, version: 2 })).rejects.toThrow("invalid_history");
});

const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const limit = 4 * 1024 * 1024;
// A forged packet whose own checksums agree, so only the scope and version checks can stop it.
async function forge(manifest: Record<string, unknown>, receipt: Record<string, unknown>) {
  const p = await prepareArchive(owner, raw);
  const bundle = JSON.parse(p.text);
  const text = JSON.stringify({ ...bundle, manifest: { ...bundle.manifest, ...manifest } });
  return { text, receipt: { ...p.receipt, ...receipt, digest: sha(text) } };
}
function history(length: number, text: string) {
  return { version: length, events: Array.from({ length }, (_, i) => ({
    seq: i + 1, actor: "parent", at: "2026-12-23T14:00:00.000Z",
    command: { requestId: randomUUID(), expected: i, instruction: text,
      ...(i ? { kind: "revise", reason: text } : { kind: "create" }) },
  })) };
}

it("confirms a stored file without a second upload when only the read-back was lost", async () => {
  const p = await prepareArchive(owner, raw);
  const { drive, files } = fake();
  const write = vi.spyOn(drive, "createIfAbsent");
  vi.spyOn(drive, "get").mockResolvedValueOnce(null).mockRejectedValueOnce(new ArchiveUnavailable("network"));
  expect(await archiveAttempt(owner, p, drive)).toEqual({ status: "pending", reason: "network" });
  expect([...files.values()]).toEqual([p.text]);
  expect(await archiveAttempt(owner, p, drive)).toEqual({ status: "verified", version: 1 });
  expect(write).toHaveBeenCalledOnce();
});
it("retries an upload that never arrived with the same key and bytes", async () => {
  const p = await prepareArchive(owner, raw);
  const { drive, files } = fake();
  const write = vi.spyOn(drive, "createIfAbsent").mockRejectedValueOnce(new ArchiveUnavailable("network"));
  expect((await archiveAttempt(owner, p, drive)).status).toBe("pending");
  expect(files.size).toBe(0);
  expect((await archiveAttempt(owner, p, drive)).status).toBe("verified");
  expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
});
it("lets one of two different histories win a version and blocks the other", async () => {
  const other = structuredClone(raw);
  other.events[0]!.command.instruction = "Інше доручення";
  const [a, b] = await Promise.all([prepareArchive(owner, raw), prepareArchive(owner, other)]);
  const { drive, files } = fake();
  // Both writers see an empty slot before either of them writes.
  vi.spyOn(drive, "get").mockResolvedValueOnce(null).mockResolvedValueOnce(null);
  expect(await Promise.all([archiveAttempt(owner, a, drive), archiveAttempt(owner, b, drive)])).toEqual([
    { status: "verified", version: 1 }, { status: "blocked", reason: "checksum" },
  ]);
  expect([...files.values()]).toEqual([a.text]);
});
it("keeps consecutive versions in separate files", async () => {
  const { drive, files } = fake();
  const next = history(2, "Звірити");
  for (const source of [{ version: 1, events: next.events.slice(0, 1) }, next]) {
    expect((await archiveAttempt(owner, await prepareArchive(owner, source), drive)).status).toBe("verified");
  }
  expect(files.size).toBe(2);
});
it("rejects a self-consistent file made for another family, case or version", async () => {
  const other = randomUUID();
  for (const [manifest, receipt] of [
    [{ familyId: other }, {}], [{ caseId: other }, {}], [{ version: 2 }, {}], [{}, { version: 2 }],
    [{ version: 2 }, { version: 2 }],
  ] as const) {
    const p = await forge(manifest, receipt);
    await expect(previewArchive(owner, p.receipt, p.text)).rejects.toThrow();
    const { drive, files } = fake();
    expect(await archiveAttempt(owner, p, drive)).toEqual({ status: "blocked", reason: "invalid_checkpoint" });
    expect(files.size).toBe(0);
  }
  const relabelled = await forge({ version: 2 }, { version: 2 });
  await expect(previewArchive(owner, relabelled.receipt, relabelled.text)).rejects.toThrow("wrong_version");
});
it("uses one file for a family or case UUID in any letter case", async () => {
  const id = { familyId: "abcdef00-0000-4000-8000-00000000000a", caseId: "abcdef00-0000-4000-8000-00000000000b" };
  const upper = { familyId: id.familyId.toUpperCase(), caseId: id.caseId.toUpperCase() };
  const p = await prepareArchive(id, raw);
  expect(await prepareArchive(upper, raw)).toEqual(p);
  const { drive, files } = fake();
  expect((await archiveAttempt(id, p, drive)).status).toBe("verified");
  const shouted = { ...p, receipt: { ...p.receipt, ...upper } };
  expect((await archiveAttempt(upper, shouted, drive)).status).toBe("verified");
  expect(files.size).toBe(1);
});
it("accepts exactly 4 MiB and rejects one byte more, counting bytes rather than characters", async () => {
  const p = await prepareArchive(owner, raw);
  const pad = (bytes: number) => p.text + " ".repeat(bytes - Buffer.byteLength(p.text));
  const exact = pad(limit), over = pad(limit + 1);
  expect(over.length).toBeLessThan(limit);
  expect((await previewArchive(owner, { ...p.receipt, digest: sha(exact) }, exact)).version).toBe(1);
  const packet = { text: over, receipt: { ...p.receipt, digest: sha(over) } };
  await expect(previewArchive(owner, packet.receipt, over)).rejects.toThrow("checksum");
  const { drive, files } = fake();
  expect((await archiveAttempt(owner, packet, drive)).status).toBe("blocked");
  expect(files.size).toBe(0);
});
it("archives the longest ordinary history and names an oversized one before saving a checkpoint", async () => {
  const full = await prepareArchive(owner, history(256, "ж".repeat(2000)));
  expect((await archiveAttempt(owner, full, fake().drive)).status).toBe("verified");
  // ESC survives the text schema but needs seven bytes after double JSON escaping.
  await expect(prepareArchive(owner, history(256, "\u001b".repeat(2000)))).rejects.toThrow("archive_too_large");
});
