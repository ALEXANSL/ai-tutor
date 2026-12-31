import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ read: vi.fn(), send: vi.fn(), run: vi.fn(), busy: vi.fn(), older: vi.fn() }));
vi.mock("@vercel/queue", () => ({ send: f.send }));
vi.mock("@/server/jobs/runner", () => ({ runJobs: f.run }));
vi.mock("./workflow", () => ({ registerDeckJobs: vi.fn() }));
vi.mock("./store", () => ({ WORK_TYPE: "presentation.prepare" }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => {
  const chain = { eq: () => chain, in: () => chain, maybeSingle: f.read };
  const older = { lte: () => older, gte: () => older, lt: () => f.older() };
  const counter = { eq: (column: string, value: string) => (column === "status" && value === "queued" ? older : counter), gt: () => f.busy() };
  return { select: () => chain, count: () => counter };
} }));
import { kickDeck, consumeDeck, handOffToNewest, resetNewestDeployment, WaitForDeck } from "./kick";

const msg = { familyId: "family", id: "presentation", jobId: "job" };
const initial = { id: msg.jobId, status: "queued", updated_at: "initial", run_after: new Date(0).toISOString(), locked_until: null };
beforeEach(() => { vi.resetAllMocks(); f.busy.mockResolvedValue({ count: 0 }); f.older.mockResolvedValue({ count: 0 }); });

it("drains all remaining checkpoints from slide seven with only broker deliveries after the single start", async () => {
  let pending: typeof initial | null = { ...initial }, scripts = 7, recordings = 6;
  const deliveries: typeof msg[] = [];
  f.read.mockImplementation(async () => ({ data: pending }));
  f.send.mockImplementation(async (_topic, message) => { deliveries.push(message); });
  f.run.mockImplementation(async () => {
    if (scripts === recordings) scripts++; else recordings++;
    pending = recordings === 14 ? null : { ...initial, updated_at: String(scripts + recordings) };
  });
  await kickDeck(msg.familyId, msg.id);
  while (deliveries.length) await consumeDeck(deliveries.shift()!);
  expect([scripts, recordings]).toEqual([14, 14]);
  expect(f.run).toHaveBeenCalledTimes(15);
  expect(f.run.mock.calls.every(([input]) => input.maxJobs === 1 && input.target.jobId === msg.jobId)).toBe(true);
  await consumeDeck(msg);
  expect(f.run).toHaveBeenCalledTimes(15);
});

it("leaves an interrupted worker's message available for redelivery after its lease", async () => {
  f.read.mockResolvedValue({ data: { ...initial, status: "running", locked_until: new Date(Date.now() + 60000).toISOString() } });
  await expect(consumeDeck(msg)).rejects.toBeInstanceOf(WaitForDeck);
  expect(f.run).not.toHaveBeenCalled();
});

it("puts a deck parked for months to rest with one accepted message instead of asking again at once", async () => {
  f.read.mockResolvedValue({ data: { ...initial, run_after: new Date(Date.now() + 60 * 86400_000).toISOString() } });
  await kickDeck(msg.familyId, msg.id);
  await consumeDeck(msg);
  await consumeDeck(msg);
  expect(f.run).not.toHaveBeenCalled();
  const options = f.send.mock.calls.map(call => call[2]);
  expect(options.every(o => o.delaySeconds > 0 && o.delaySeconds < o.retentionSeconds)).toBe(true);
  expect(options[1].idempotencyKey).toBe(options[2].idempotencyKey);
});

it("does not acknowledge a step when publication of its successor fails", async () => {
  f.read.mockResolvedValueOnce({ data: initial }).mockResolvedValueOnce({ data: { ...initial, updated_at: "next" } });
  f.send.mockRejectedValueOnce(new Error("broker unavailable"));
  await expect(consumeDeck(msg)).rejects.toThrow("broker unavailable");
});

it("recovers an overdue checkpoint even if the broker remembers a previous wake", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(initial.run_after));
    f.read.mockResolvedValue({ data: initial });
    await kickDeck(msg.familyId, msg.id);
    await kickDeck(msg.familyId, msg.id);
    vi.advanceTimersByTime(300001);
    await kickDeck(msg.familyId, msg.id);
    const keys = f.send.mock.calls.map(call => call[2].idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
  } finally { vi.useRealTimers(); }
});

it("waits its turn while another deck is already being prepared", async () => {
  f.read.mockResolvedValue({ data: initial });
  f.busy.mockResolvedValue({ count: 1 });
  await expect(consumeDeck(msg)).rejects.toBeInstanceOf(WaitForDeck);
  expect(f.run).not.toHaveBeenCalled();
  f.busy.mockResolvedValue({ count: 0 });
  f.read.mockResolvedValueOnce({ data: initial }).mockResolvedValueOnce({ data: null });
  await consumeDeck(msg);
  expect(f.run).toHaveBeenCalledTimes(1);
});

it("lets the oldest live deck finish before a newer deck takes the free slot", async () => {
  f.read.mockResolvedValue({ data: { ...initial, created_at: "2026-12-13T10:50:00Z" } });
  f.older.mockResolvedValue({ count: 1 });
  await expect(consumeDeck(msg)).rejects.toBeInstanceOf(WaitForDeck);
  expect(f.run).not.toHaveBeenCalled();
  f.older.mockResolvedValue({ count: 0 });
  f.read.mockResolvedValueOnce({ data: { ...initial, created_at: "2026-12-13T10:50:00Z" } }).mockResolvedValueOnce({ data: null });
  await consumeDeck(msg);
  expect(f.run).toHaveBeenCalledTimes(1);
});

describe("D-197: a deck started on an older deployment moves to the newest one", () => {
  const env = { ...process.env };
  beforeEach(() => { resetNewestDeployment(); process.env.VERCEL_ENV = "production"; process.env.VERCEL_DEPLOYMENT_ID = "dpl_old"; process.env.VERCEL_PROJECT_PRODUCTION_URL = "aitutorua.com"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key"; });
  afterEach(() => { process.env = { ...env }; });
  it("hands over and does no work here when production runs newer code", async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => { calls.push([url, init]); return init?.method === "POST" ? new Response(null, { status: 202 }) : Response.json({ deployment: "dpl_new" }); });
    expect(await handOffToNewest("family", "deck", fetchImpl as unknown as typeof fetch)).toBe(true);
    expect(calls.map(([url, init]) => `${init?.method ?? "GET"} ${url}`)).toEqual(["GET https://aitutorua.com/api/presentations/continue", "POST https://aitutorua.com/api/presentations/continue"]);
    expect(JSON.parse(String(calls[1]![1]!.body))).toEqual({ familyId: "family", id: "deck", handoff: true });
  });
  it("keeps the deck here on the newest deployment or when production cannot be asked", async () => {
    const same = vi.fn(async () => Response.json({ deployment: "dpl_old" }));
    expect(await handOffToNewest("family", "deck", same as unknown as typeof fetch)).toBe(false);
    resetNewestDeployment();
    const down = vi.fn(async () => { throw new Error("offline"); });
    expect(await handOffToNewest("family", "deck", down as unknown as typeof fetch)).toBe(false);
    resetNewestDeployment();
    const refused = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? new Response(null, { status: 403 }) : Response.json({ deployment: "dpl_new" }));
    expect(await handOffToNewest("family", "deck", refused as unknown as typeof fetch)).toBe(false);
  });
  it("does nothing outside production", async () => {
    process.env.VERCEL_ENV = "preview";
    const fetchImpl = vi.fn();
    expect(await handOffToNewest("family", "deck", fetchImpl as unknown as typeof fetch)).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
