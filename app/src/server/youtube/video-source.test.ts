import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/env", () => ({ getServerSecret: () => "x" }));
import { putInPieces } from "./client";
import { rangeSource, sourceSeconds } from "./video-source";

/** ftyp, a large mdat, then moov with a leading box before mvhd (Pictory and editors often put moov last). */
function mp4(seconds: number, media = 400_000) {
  const bytes = new Uint8Array(16 + media + 140);
  const view = new DataView(bytes.buffer);
  const box = (at: number, size: number, name: string) => { view.setUint32(at, size); [...name].forEach((c, i) => { bytes[at + 4 + i] = c.charCodeAt(0); }); };
  box(0, 16, "ftyp");
  box(16, media, "mdat");
  for (let i = 24; i < 16 + media; i++) bytes[i] = (i * 31) % 251;
  const moov = 16 + media;
  box(moov, 140, "moov");
  box(moov + 8, 16, "free");
  box(moov + 24, 116, "mvhd");
  view.setUint32(moov + 32 + 12, 1000);
  view.setUint32(moov + 32 + 16, seconds * 1000);
  return bytes;
}
/** Storage that answers byte ranges; `fail` says which request numbers break. */
const storage = (file: Uint8Array, fail: number[] = []) => {
  let n = 0;
  return vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (fail.includes(++n)) throw new Error("connection reset");
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec((init!.headers as Record<string, string>).range!)!;
    const part = file.slice(Number(a), Number(b) + 1);
    return new Response(part, { status: 206, headers: { "content-range": `bytes ${a}-${Number(a) + part.length - 1}/${file.length}` } });
  });
};
const PIECE = 64 * 1024;
/** YouTube's resumable address: keeps what it got, 308 until complete. `trouble(n)` may break request n. */
const youtube = (total: number, trouble: (n: number) => "before" | "after" | "half" | "503" | null = () => null) => {
  const got = new Uint8Array(total);
  let has = 0, n = 0, videos = 0;
  const reply = () => {
    if (has === total) { videos ||= 1; return Response.json({ id: "AAAAAAAAAAA", status: { privacyStatus: "private" } }); }
    return new Response(null, { status: 308, headers: has ? { range: `bytes=0-${has - 1}` } : {} });
  };
  const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const what = trouble(++n);
    if (what === "before") throw new Error("connection reset");
    if (what === "503") return new Response("busy", { status: 503 });
    const range = (init!.headers as Record<string, string>)["content-range"]!;
    const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
    if (m) {
      const body = init!.body as unknown as Uint8Array;
      expect(Number(m[1])).toBe(has);
      expect(body.length).toBe(Number(m[2]) - Number(m[1]) + 1);
      const take = what === "half" ? body.subarray(0, body.length / 2) : body;
      got.set(take, has);
      has += take.length;
    }
    if (what === "after") throw new Error("connection reset");
    return reply();
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, got, videos: () => videos };
};

describe("a big stored video goes to YouTube in pieces (D-254)", () => {
  it("reads the length without the whole file, with moov at the end", async () => {
    const file = mp4(481);
    const fetchImpl = storage(file);
    const source = await rangeSource("https://s/x", fetchImpl as unknown as typeof fetch, 0);
    expect(source.size).toBe(file.length);
    expect(await sourceSeconds(source)).toBe(481);
    const asked = fetchImpl.mock.calls.slice(1).map(c => /=(\d+)-(\d+)/.exec((c[1]!.headers as Record<string, string>).range!)!).reduce((s, m) => s + Number(m[2]) - Number(m[1]) + 1, 0);
    expect(asked).toBeLessThan(200);
    expect(await sourceSeconds({ size: 64, read: async (a, b) => new Uint8Array(b - a) })).toBeNull();
  });

  it("arrives byte for byte", async () => {
    const file = mp4(60);
    const source = await rangeSource("https://s/x", storage(file) as unknown as typeof fetch, 0);
    const yt = youtube(file.length);
    const res = await putInPieces("https://y/u", source, yt.fetchImpl, PIECE, 0);
    expect((await res.json()).id).toBe("AAAAAAAAAAA");
    expect(Buffer.compare(yt.got, file)).toBe(0);
  });

  it("goes on from what YouTube has after lost connections, short pieces and 503, without a second video", async () => {
    const file = mp4(60);
    const source = await rangeSource("https://s/x", storage(file, [3, 4]) as unknown as typeof fetch, 0);
    const pieces = Math.ceil(file.length / PIECE);
    const script: Record<number, "before" | "after" | "half" | "503"> = { 1: "before", 4: "after", 6: "half", 8: "503" };
    const yt = youtube(file.length, n => script[n] ?? null);
    const res = await putInPieces("https://y/u", source, yt.fetchImpl, PIECE, 0);
    expect((await res.json()).id).toBe("AAAAAAAAAAA");
    expect(Buffer.compare(yt.got, file)).toBe(0);
    expect(yt.videos()).toBe(1);
    expect(vi.mocked(yt.fetchImpl).mock.calls.length).toBeGreaterThan(pieces);
  });

  it("finds the finished video when the answer to the last piece is lost", async () => {
    const file = mp4(60);
    const source = await rangeSource("https://s/x", storage(file) as unknown as typeof fetch, 0);
    const last = Math.ceil(file.length / PIECE);
    const yt = youtube(file.length, n => n === last ? "after" : null);
    expect((await (await putInPieces("https://y/u", source, yt.fetchImpl, PIECE, 0)).json()).id).toBe("AAAAAAAAAAA");
    expect(vi.mocked(yt.fetchImpl).mock.calls.length).toBe(last + 1);
  });

  it("gives up on a dead address and never reads a whole file when ranges are ignored", async () => {
    const file = mp4(60);
    const source = await rangeSource("https://s/x", storage(file) as unknown as typeof fetch, 0);
    await expect(putInPieces("https://y/u", source, youtube(file.length, () => "before").fetchImpl, PIECE, 0)).rejects.toThrow(/did not answer/);
    await expect(rangeSource("https://s/x", (async () => new Response(file)) as unknown as typeof fetch, 0)).rejects.toThrow(/200/);
  });
});
