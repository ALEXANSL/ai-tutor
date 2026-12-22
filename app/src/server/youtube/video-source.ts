import "server-only";

/**
 * D-254 (Alex 2026-12-22: an 8-minute episode is 537 MB): a video read piece by piece instead of whole into memory,
 * so a file of up to 2 GB can travel from private storage to YouTube without running the server out of memory.
 */
export interface VideoSource {
  size: number;
  /** Bytes from `start` up to (not including) `end`. */
  read(start: number, end: number): Promise<Uint8Array>;
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const ATTEMPTS = 4;

/** A file behind a link that answers byte ranges (Supabase signed links do). A broken piece is asked for again. */
export async function rangeSource(url: string, fetchImpl: typeof fetch = fetch, pauseMs = 1000): Promise<VideoSource> {
  const part = async (start: number, end: number) => {
    let last: Error = new Error("no answer");
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (attempt) await wait(pauseMs * 2 ** (attempt - 1));
      try {
        const res = await fetchImpl(url, { headers: { range: `bytes=${start}-${end - 1}` }, cache: "no-store", signal: AbortSignal.timeout(60_000) });
        // 200 would be the whole file: never read that into memory.
        if (res.status !== 206) { await res.body?.cancel().catch(() => undefined); throw new Error(`storage answered ${res.status}`); }
        const total = Number(/\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1]);
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (!Number.isSafeInteger(total) || bytes.length !== Math.min(end, total) - start) throw new Error("storage sent an incomplete piece");
        return { total, bytes };
      } catch (error) { last = error as Error; }
    }
    throw last;
  };
  const first = await part(0, 64 * 1024);
  return {
    size: first.total,
    async read(start, end) {
      const to = Math.min(end, first.total);
      if (to <= start) return new Uint8Array(0);
      return to <= first.bytes.length ? first.bytes.slice(start, to) : (await part(start, to)).bytes;
    },
  };
}

/** Length of an MP4/MOV in seconds from its «mvhd» box, reading only the box headers (null when it cannot be read).
 * Same answer as `mp4Seconds`, for files too big to hold in memory; «moov» may stand after the video data. */
export async function sourceSeconds(source: VideoSource): Promise<number | null> {
  const find = async (from: number, to: number, name: string) => {
    let at = from;
    for (let boxes = 0; at + 8 <= to && boxes < 1000; boxes++) {
      const bytes = await source.read(at, Math.min(at + 16, to));
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      let size = view.getUint32(0);
      let head = 8;
      if (size === 1) { if (bytes.length < 16) return null; size = Number(view.getBigUint64(8)); head = 16; }
      else if (size === 0) size = to - at;
      if (size < head || at + size > to) return null;
      if (String.fromCharCode(...bytes.subarray(4, 8)) === name) return { from: at + head, to: at + size };
      at += size;
    }
    return null;
  };
  const moov = await find(0, source.size, "moov");
  const mvhd = moov && await find(moov.from, moov.to, "mvhd");
  if (!mvhd) return null;
  const bytes = await source.read(mvhd.from, Math.min(mvhd.from + 32, mvhd.to));
  if (bytes.length < 32) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const v1 = bytes[0] === 1;
  const scale = view.getUint32(v1 ? 20 : 12);
  const length = v1 ? Number(view.getBigUint64(24)) : view.getUint32(16);
  return scale > 0 ? Math.round(length / scale) : null;
}
