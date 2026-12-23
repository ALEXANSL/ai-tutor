import { randomUUID } from "node:crypto";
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
