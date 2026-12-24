/**
 * When every slide starts, read from the finished MP4 itself (YTGC T19). The render glues one clip per
 * slide (server/decks/video.ts), so a slide starts with a key frame. Narration files can't tell this:
 * long pauses are cut from them while rendering.
 */
/** `segmentArgs` never sets a key frame interval, so x264 adds its own key frame after this many frames. */
const ENCODER_KEY_FRAME = 250;
/** Slide clips run at 2 frames a second, the channel's opening clip at 25 (`introArgs`). */
const isOpeningFrame = (seconds: number) => seconds > 0.03 && seconds < 0.05;

export interface Timeline { starts: number[]; duration: number }
export type Box = { type: string; from: number; to: number };

/** Boxes between two offsets. A box that runs past the end stops the reading: the rest is not here. */
export function boxes(view: DataView, from: number, to: number): Box[] {
  const found: Box[] = [];
  for (let at = from; at + 8 <= to;) {
    let size = view.getUint32(at), head = 8;
    const type = String.fromCharCode(...[4, 5, 6, 7].map(i => view.getUint8(at + i)));
    if (size === 1) { if (at + 16 > to) break; size = Number(view.getBigUint64(at + 8)); head = 16; }
    if (size < head || at + size > to) break;
    found.push({ type, from: at + head, to: at + size });
    at += size;
  }
  return found;
}

/** Null whenever the file doesn't look exactly like a render of `slides` slides. */
export function slideStarts(file: Uint8Array, slides: number): Timeline | null {
  try {
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const inside = (box: Box | undefined, type: string) => box && boxes(view, box.from, box.to).find(b => b.type === type);
    const moov = boxes(view, 0, view.byteLength).find(b => b.type === "moov");
    const media = moov && boxes(view, moov.from, moov.to).filter(b => b.type === "trak").map(t => inside(t, "mdia"))
      .find(m => { const h = inside(m, "hdlr"); return h && view.getUint32(h.from + 8) === 0x76696465; /* vide */ });
    const header = inside(media, "mdhd"), table = inside(inside(media, "minf"), "stbl"), times = inside(table, "stts"), keys = inside(table, "stss"), shifts = inside(table, "ctts");
    if (!header || !times || !keys || slides < 1) return null;
    const scale = view.getUint32(header.from + (view.getUint8(header.from) === 1 ? 20 : 12));

    const at: number[] = [], length: number[] = [];
    let clock = 0;
    for (let i = 0, n = view.getUint32(times.from + 4); i < n; i++) {
      const count = view.getUint32(times.from + 8 + i * 8), delta = view.getUint32(times.from + 12 + i * 8);
      if (at.length + count > 500_000) return null;
      for (let j = 0; j < count; j++) { at.push(clock / scale); length.push(delta / scale); clock += delta; }
    }
    // A frame is stored before it is shown. The shift differs between the opening clip and the slides, so it can't be left out.
    const shift: number[] = [];
    if (shifts) for (let i = 0, n = view.getUint32(shifts.from + 4); i < n; i++) {
      const count = view.getUint32(shifts.from + 8 + i * 8), value = view.getInt32(shifts.from + 12 + i * 8) / scale;
      if (shift.length + count > at.length) return null;
      for (let j = 0; j < count; j++) shift.push(value);
    }
    const shown = (frame: number) => at[frame]! + (shift[frame] ?? 0) - (shift[0] ?? 0);
    const opening = length.findLastIndex(isOpeningFrame), starts: number[] = [];
    let last = -1;
    for (let i = 0, n = view.getUint32(keys.from + 4); i < n; i++) {
      const frame = view.getUint32(keys.from + 8 + i * 4) - 1;
      if (at[frame] === undefined) return null;
      if (frame <= opening) continue;
      if (last < 0 || frame - last !== ENCODER_KEY_FRAME) starts.push(shown(frame));
      last = frame;
    }
    return starts.length === slides ? { starts, duration: clock / scale } : null;
  } catch { return null; }
}
