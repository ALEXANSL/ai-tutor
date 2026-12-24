import { afterEach, expect, it, vi } from "vitest";
import { playbackTiming, summarize } from "./playbackTiming";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("uses midpoint median and nearest-rank p95 and excludes absent metrics", () => {
  expect(summarize([NaN, -1, Infinity])).toBeNull();
  expect(summarize([8, 0, 2])).toEqual({ n: 3, median: 2, p95: 8 });
  expect(summarize(Array.from({ length: 20 }, (_, i) => 20 - i))).toEqual({ n: 20, median: 10.5, p95: 19 });
});

it("stays off by default and tolerates blocked storage", () => {
  const getItem = vi.fn().mockReturnValueOnce(null).mockImplementation(() => { throw Error(); });
  vi.stubGlobal("sessionStorage", { getItem });
  expect(playbackTiming(0)).toBeUndefined();
  expect(playbackTiming(0)).toBeUndefined();
});

it("pairs the same turn, ignores unknown header data, separates devices and records once", () => {
  const getItem = vi.fn().mockReturnValue("phone");
  vi.stubGlobal("sessionStorage", { getItem });
  const table = vi.spyOn(console, "table").mockImplementation(() => {});
  const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
  const timer = playbackTiming(0)!;
  clock.mockReturnValue(1800);
  timer.response(new Response(null, { headers: { "Server-Timing": "total;dur=720.1, private;dur=1, tts;dur=bad" } }));
  expect(table).not.toHaveBeenCalled();
  clock.mockReturnValue(1900);
  timer.started();
  timer.started();
  expect(table).toHaveBeenCalledTimes(1);
  expect(table.mock.calls[0]![0]).toEqual([
    ...[["toPlayback", 1900], ["beforeRequest", 1000], ["request", 800], ["afterResponse", 100], ["total", 720.1]]
      .map(([metric, last]) => ({ device: "phone", metric, last, n: 1, median: last, p95: last })),
  ]);
  getItem.mockReturnValue("desktop");
  const desktop = playbackTiming(1800)!;
  desktop.response(new Response());
  desktop.started();
  expect(table.mock.calls[1]![0]).toHaveLength(4);
  expect(table.mock.calls[1]![0][0]).toMatchObject({ device: "desktop", n: 1, last: 100 });
});
