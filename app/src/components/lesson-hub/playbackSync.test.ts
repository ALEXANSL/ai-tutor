import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPlaybackSync } from "./playbackSync";

const send = vi.fn(), state = vi.fn();
const json = (body: object) => new Response(JSON.stringify(body));
const bodies = () => send.mock.calls.map(([, init]) => JSON.parse(init.body as string));
const heard = (fromMs: number, toMs: number, started?: boolean) => ({ slide: 0, fromMs, toMs, rate: 1, started });
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
beforeEach(() => { send.mockReset(); state.mockReset(); vi.stubGlobal("fetch", send); });
afterEach(() => { vi.unstubAllGlobals(); });

it("opens one session, then sends in order with one message at a time", async () => {
  send.mockResolvedValueOnce(json({ status: "open", sessionId: "s1", revision: 1 })).mockResolvedValueOnce(json({ status: "ok", revision: 2, current: true })).mockResolvedValueOnce(json({ status: "ok", revision: 3, current: true }));
  const sync = createPlaybackSync("deck", "v", state);
  sync.push(heard(0, 0, true)); sync.push(heard(0, 10));
  await settle();
  sync.push(heard(10, 20));
  await settle();
  expect(bodies().map(b => [b.kind, b.stretches?.map((s: { sequence: number }) => s.sequence)])).toEqual([["open", undefined], ["played", [1, 2]], ["played", [3]]]);
  expect(state).toHaveBeenLastCalledWith({ status: "saved", revision: 3, owner: true });
});

it("keeps unsent stretches after a failure and opens again when the session is gone", async () => {
  send.mockResolvedValueOnce(json({ status: "open", sessionId: "s1", revision: 1 })).mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(json({ status: "unknown" })).mockResolvedValueOnce(json({ status: "open", sessionId: "s2", revision: 2 })).mockResolvedValueOnce(json({ status: "ok", revision: 3, current: true }));
  const sync = createPlaybackSync("deck", "v", state);
  sync.push(heard(0, 10)); await settle();
  expect(state).toHaveBeenLastCalledWith({ status: "waiting" });
  sync.push(heard(10, 20)); await settle();
  expect(bodies().at(-1)).toMatchObject({ sessionId: "s2", stretches: [{ sequence: 1 }, { sequence: 2 }] });
});

it("takes the place back only when play is pressed, and stops when the lesson has changed", async () => {
  send.mockResolvedValueOnce(json({ status: "open", sessionId: "s1", revision: 1 })).mockResolvedValueOnce(json({ status: "ok", revision: 2, current: false }))
    .mockResolvedValueOnce(json({ status: "ok", revision: 3, current: false })).mockResolvedValueOnce(new Response(null, { status: 409 }));
  const sync = createPlaybackSync("deck", "v", state);
  sync.push(heard(0, 10)); await settle();
  sync.push(heard(10, 20)); await settle();
  expect(bodies().at(-1)).toMatchObject({ kind: "played", sessionId: "s1" });
  expect(state).toHaveBeenLastCalledWith({ status: "saved", revision: 3, owner: false });
  sync.push(heard(20, 20, true)); await settle();
  expect(bodies().at(-1).kind).toBe("open");
  expect(state).toHaveBeenLastCalledWith({ status: "stopped" });
  sync.push(heard(20, 30)); await settle();
  expect(send).toHaveBeenCalledTimes(4);
});
