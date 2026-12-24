import { afterEach, expect, it, vi } from "vitest";
import { ask } from "../api";
import { problemText, studioValue } from "./words";

const reply = (body: string, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));
afterEach(() => vi.unstubAllGlobals());

it("never takes a foreign, empty or failed answer for a success", async () => {
  for (const [body, status] of [["<html>", 200], ["{}", 200], ["Request Entity Too Large", 413], ['{"data":{}}', 500], ['{"error":{"message":"Уже змінили"}}', 409]] as const) {
    reply(body, status);
    expect((await ask("kids/imports")).ok, `${status} ${body}`).toBe(false);
  }
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
  expect((await ask("kids/imports")).ok).toBe(false);
  reply('{"data":[]}');
  expect(await ask("kids/imports")).toEqual({ ok: true, data: [] });
});
it("leaves a cancelled request to the caller", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("", "AbortError"); }));
  await expect(ask("kids/imports")).rejects.toThrow();
});
it("tells a missing number from a zero and names the line of a problem", () => {
  expect([studioValue("impressions", null), studioValue("impressions", 0), studioValue("impressionsCtr", 0.87)]).toEqual(["—", "0", "0,87 %"]);
  expect(problemText({ file: "a.csv", code: "bad_number", line: 14, detail: "Перегляди: 1.5" } as never)).toBe("a.csv, рядок 14: незрозуміле число («Перегляди: 1.5»).");
});
