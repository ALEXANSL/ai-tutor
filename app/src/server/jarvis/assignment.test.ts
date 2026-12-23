import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { createServiceClient } from "@/server/supabase/clients";
import { applyAssignment, assignmentStore, readAssignment, type AssignmentStore } from "./assignment";

vi.mock("@/server/supabase/clients", () => ({ createServiceClient: vi.fn() }));

function memory(): AssignmentStore {
  let db: Parameters<AssignmentStore["commit"]>[1] | null = null;
  return {
    async read() { return structuredClone(db); },
    async commit(expected, next) {
      if ((db?.version ?? 0) !== expected) return false;
      db = structuredClone(next);
      return true;
    },
  };
}
const cmd = (expected: number, kind: string) => ({ requestId: randomUUID(), expected, kind });
const create = () => ({ ...cmd(0, "create"), instruction: "Перевірити тест" });
async function delivered() {
  const store = memory();
  await applyAssignment(store, "parent", create());
  await applyAssignment(store, "parent", cmd(1, "deliver"));
  return store;
}

it("concurrent creation and retry after lost acknowledgement have one receipt", async () => {
  const store = memory();
  const c = create();
  const pair = await Promise.all([applyAssignment(store, "parent", c), applyAssignment(store, "parent", c)]);
  expect(pair.map(r => r.status).sort()).toEqual(["applied", "replayed"]);
  await applyAssignment(store, "parent", cmd(1, "deliver"));
  expect(await applyAssignment(store, "parent", c)).toMatchObject({ status: "replayed", seq: 1, latest: { version: 2 } });
  expect((await applyAssignment(store, "parent", { ...c, instruction: "Інша умова" })).status).toBe("key_conflict");
});

it("two readers race for one assignment, the loser cannot start or reuse the winning key", async () => {
  const store = await delivered();
  const a = cmd(2, "accept"), b = cmd(2, "accept");
  const pair = await Promise.all([applyAssignment(store, "codex", a), applyAssignment(store, "claude", b)]);
  expect(pair.map(r => r.status).sort()).toEqual(["applied", "stale"]);
  const { state, events } = await readAssignment(store);
  expect(events).toHaveLength(3);
  const other = state.owner === "codex" ? "claude" : "codex";
  expect((await applyAssignment(store, other, events[2]!.command)).status).toBe("key_conflict");
  expect((await applyAssignment(store, other, cmd(3, "start"))).status).toBe("blocked");
});

it("requires stop acknowledgement before replacement and rejects delayed work", async () => {
  const store = await delivered();
  await applyAssignment(store, "claude", cmd(2, "accept"));
  await applyAssignment(store, "claude", cmd(3, "start"));
  const revise = { ...cmd(4, "revise"), instruction: "Оновити тест", reason: "Зміна умови" };
  expect((await applyAssignment(store, "parent", revise)).status).toBe("blocked");
  const release = { ...cmd(4, "release"), reason: "Зупинено" };
  expect((await applyAssignment(store, "codex", release)).status).toBe("blocked");
  await applyAssignment(store, "claude", release);
  await applyAssignment(store, "parent", { ...revise, expected: 5, requestId: randomUUID() });
  const old = await applyAssignment(store, "claude", { ...cmd(4, "submit"), pr: 1 });
  expect(old).toMatchObject({ status: "stale", latest: { version: 6, state: { revision: 2, phase: "assigned" } } });
  expect(old.latest.events[0]!.command).toMatchObject({ instruction: "Перевірити тест" });
});

it("requires proof and a separate parent verification", async () => {
  const store = await delivered();
  await applyAssignment(store, "codex", cmd(2, "accept"));
  await applyAssignment(store, "codex", cmd(3, "start"));
  await expect(applyAssignment(store, "codex", cmd(4, "submit"))).rejects.toThrow();
  await applyAssignment(store, "codex", { ...cmd(4, "submit"), pr: 123 });
  expect((await applyAssignment(store, "codex", cmd(5, "verify"))).status).toBe("blocked");
  const result = await applyAssignment(store, "parent", cmd(5, "verify"));
  expect(result.latest.state).toMatchObject({ phase: "verified", pr: 123 });
});

it("rejects injected authority and corrupt sequences before writing", async () => {
  const store = await delivered();
  await expect(applyAssignment(store, "codex", { ...cmd(2, "accept"), actor: "parent" })).rejects.toThrow();
  const { events, version } = await readAssignment(store);
  events[1]!.seq = 4;
  await expect(readAssignment({ ...store, read: async () => ({ events, version }) })).rejects.toThrow("invalid_history");
});

it("scopes the actual PostgREST requests and guards PATCH by version", async () => {
  const family = randomUUID(), id = randomUUID();
  const requests: URL[] = [];
  const store = memory();
  const { version, events } = (await applyAssignment(store, "parent", create())).latest;
  const client = createClient("https://example.invalid", "unit-test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      requests.push(new URL(String(input)));
      return Response.json(init?.method === "PATCH" ? [] : [{ payload: { version, events } }]);
    } },
  });
  vi.mocked(createServiceClient).mockReturnValue(client);
  const result = await applyAssignment(assignmentStore(family, id), "parent", cmd(1, "deliver"));
  expect(result.status).toBe("stale");
  expect(requests).toHaveLength(3);
  for (const url of requests) {
    expect(url.searchParams.get("family_id")).toBe("eq." + family);
    expect(url.searchParams.get("id")).toBe("eq." + id);
    expect(url.searchParams.get("type")).toBe("eq.jarvis.assignment");
  }
  expect(requests[1]!.searchParams.get("payload->>version")).toBe("eq.1");
});

it("revokes a lost worker without treating revocation as proof of an external stop", async () => {
  const store = await delivered();
  await applyAssignment(store, "claude", cmd(2, "accept"));
  await applyAssignment(store, "claude", cmd(3, "start"));
  const revoke = { ...cmd(4, "revoke"), reason: "Session expired" };
  expect((await applyAssignment(store, "codex", revoke)).status).toBe("blocked");
  expect((await applyAssignment(store, "parent", revoke)).latest.state).toMatchObject({ phase: "assigned", stopPending: "claude" });
  expect((await applyAssignment(store, "parent", cmd(5, "deliver"))).status).toBe("blocked");
  const stop = { ...cmd(5, "confirmStop"), reason: "Checked no outstanding job" };
  expect((await applyAssignment(store, "claude", stop)).status).toBe("blocked");
  await applyAssignment(store, "parent", stop);
  await applyAssignment(store, "parent", cmd(6, "deliver"));
  await applyAssignment(store, "codex", cmd(7, "accept"));
  const late = await applyAssignment(store, "claude", { ...cmd(4, "submit"), pr: 123 });
  expect(late).toMatchObject({ status: "stale", latest: { state: { owner: "codex" } } });
});

it("recognises mixed case requests and stops retries on unavailable IDs", async () => {
  const store = memory();
  const c = create();
  await applyAssignment(store, "parent", c);
  expect((await applyAssignment(store, "parent", { ...c, requestId: c.requestId.toUpperCase() })).status).toBe("replayed");
  expect((await applyAssignment({ ...memory(), commit: async () => false }, "parent", c)).status).toBe("id_unavailable");
});

it("reserves the final four slots after delivery", async () => {
  const store = memory();
  const events = Array.from({ length: 251 }, (_, i) => ({
    seq: i + 1, actor: "parent", at: new Date().toISOString(),
    command: i ? { ...cmd(i, "revise"), instruction: "next", reason: "change" } : create(),
  }));
  const seeded = { ...store, commit: async () => true, read: async () => ({ version: events.length, events }) };
  expect((await applyAssignment(seeded, "parent", cmd(251, "deliver"))).status).toBe("applied");
  events.push({ seq: 252, actor: "parent", at: new Date().toISOString(),
    command: { ...cmd(251, "revise"), instruction: "changed", reason: "new scope" } });
  expect((await applyAssignment(seeded, "parent", cmd(252, "deliver"))).status).toBe("history_full");
});
