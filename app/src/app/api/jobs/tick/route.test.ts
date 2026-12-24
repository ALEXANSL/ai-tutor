import { beforeEach, expect, it, vi } from "vitest";

const { f, step } = vi.hoisted(() => {
  const f = { rpc: vi.fn(), order: [] as string[] };
  return { f, step: (name: string) => async () => { f.order.push(name); } };
});
vi.mock("server-only", () => ({}));
vi.mock("@/server/env", () => ({ getServerSecret: () => "secret" }));
vi.mock("@/server/jobs/cron-auth", () => ({ isCronAuthorized: (h: string | null) => h === "Bearer secret" }));
vi.mock("@/server/decks/sweep", () => ({ recoverDeckQueue: step("decks") }));
vi.mock("@/server/ingest/pipeline", () => ({ JOB: { sync: "sync" } }));
vi.mock("@/server/jobs/kick", () => ({ ensureJobHandlers: () => undefined }));
vi.mock("@/server/jobs/runner", () => ({ enqueueJob: step("sync"), runJobs: async () => { f.order.push("queue"); return { processed: 3 }; } }));
vi.mock("@/server/youtube/agent", () => ({ keepAllChannelsTidy: step("publishing") }));
vi.mock("@/server/scenarios/kick", () => ({ continueScenarioWork: step("scenarios") }));
vi.mock("@/lib/youtube-growth/flags", () => ({ GROWTH_FLAGS: { ui: false, read: false, imports: false, links: false, editorial: false } }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ rpc: f.rpc, from: () => ({ select: () => ({ returns: async () => ({ data: [{ id: "F1" }] }) }) }) }) }));

import { GET } from "./route";

const tick = (query = "", auth = "Bearer secret") => GET(new Request(`https://app.test/api/jobs/tick${query}`, { headers: { authorization: auth } }));
const NIGHT = ["decks", "sync", "publishing", "queue", "scenarios"];
beforeEach(() => { f.order.length = 0; f.rpc.mockReset().mockImplementation(async () => { f.order.push("purge"); return { data: 2, error: null }; }); });

it("clears expired growth data every night, even with the center switched off (Q11, Q23)", async () => {
  expect(await (await tick("?sync=1")).json()).toEqual({ processed: 3 });
  expect(f.order).toEqual(["purge", ...NIGHT]); expect(f.rpc).toHaveBeenCalledWith("growth_purge", { p_limit: 200 });
});
it("publishes and runs the queue as usual when the clearing fails", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  f.rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "timeout" } });
  expect((await tick("?sync=1")).status).toBe(200); expect(f.order).toEqual(NIGHT);
  f.order.length = 0; f.rpc.mockRejectedValue(new Error("no network"));
  expect((await tick("?sync=1")).status).toBe(200); expect(f.order).toEqual(NIGHT); expect(log).toHaveBeenCalled(); log.mockRestore();
});
it("does nothing extra on the other runs, and nothing at all for a stranger", async () => {
  await tick(); await tick("?youtube=1"); expect(f.rpc).not.toHaveBeenCalled();
  f.order.length = 0; expect((await tick("?sync=1", "x")).status).toBe(401); expect(f.order).toEqual([]); expect(f.rpc).not.toHaveBeenCalled();
});
