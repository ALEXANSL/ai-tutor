import "server-only";
import { join } from "node:path";
import sharp from "sharp";
import { unzipSync, strFromU8 } from "fflate";

const CHUNK = 256 * 1024;
const MAX_READ = 16 * 1024 * 1024;
export type ReadRange = (start: number, end: number) => Promise<{ bytes: Uint8Array; start: number | null; total: number | null }>;

/** Fetch the page tree, first page and its resources, without prefetching the rest of the book. */
export async function firstPage(read: ReadRange) {
  const first = await read(0, CHUNK - 1);
  if (first.bytes.length > MAX_READ || (first.start !== null && (first.start !== 0 || !first.total))) throw new Error("invalid range");
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const { createCanvas } = await import("@napi-rs/canvas");
  const length = first.total ?? first.bytes.length;
  const partial = length > first.bytes.length;
  let budget = MAX_READ - first.bytes.length;
  const range = new pdf.PDFDataRangeTransport(length, first.bytes, true);
  let fail!: (e: unknown) => void;
  const failed = new Promise<never>((_, reject) => { fail = reject; });
  range.requestDataRange = (begin, end) => {
    budget -= end - begin;
    if (budget < 0 || end > length || begin < 0) { fail(new Error("preview limit")); return; }
    void read(begin, end - 1).then(r => {
      if (r.start !== begin || r.total !== length || r.bytes.length !== end - begin) throw new Error("invalid range");
      range.onDataRange(begin, r.bytes);
    }).catch(fail);
  };
  const task = pdf.getDocument({
    ...(partial ? { range } : { data: first.bytes }), rangeChunkSize: CHUNK, disableStream: true, disableAutoFetch: true,
    disableFontFace: true, maxImageSize: 24_000_000, standardFontDataUrl: join(process.cwd(), "node_modules/pdfjs-dist/standard_fonts") + "/",
  });
  const timer = setTimeout(() => fail(new Error("preview timeout")), 20000);
  try {
    const doc = await Promise.race([task.promise, failed]);
    const page = await Promise.race([doc.getPage(1), failed]);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(720 / base.width, 640 / base.height) });
    const canvas = createCanvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)));
    await Promise.race([page.render({ canvas: canvas as unknown as HTMLCanvasElement,
      canvasContext: canvas.getContext("2d") as unknown as CanvasRenderingContext2D, viewport, background: "#ffffff" }).promise, failed]);
    return await canvas.encode("webp", 83);
  } finally {
    clearTimeout(timer);
    await task.destroy();
  }
}

// Only decompress the container, package and selected raster image.
function entry(zip: Uint8Array, path: string, limit: number) {
  let count = 0;
  const file = unzipSync(zip, { filter: e => {
    if (++count > 10000) throw new Error("too many entries");
    if (e.name !== path) return false;
    if (e.originalSize > limit) throw new Error("entry too large");
    return true;
  } })[path];
  if (!file) throw new Error("missing cover");
  return file;
}

function attribute(tag: string, key: string) {
  return new RegExp("\\s" + key + "\\s*=\\s*([\"'])(.*?)\\1", "i").exec(tag)?.[2];
}

export function epubImage(zip: Uint8Array) {
  const xml = strFromU8(entry(zip, "META-INF/container.xml", 128 * 1024));
  const path = attribute(xml.match(/<rootfile\b[^>]*>/i)?.[0] ?? "", "full-path");
  if (!path) throw new Error("no package");
  const opf = strFromU8(entry(zip, path, 2 * 1024 * 1024));
  const meta = opf.match(/<meta\b[^>]*>/gi)?.find(t => attribute(t, "name") === "cover");
  const id = meta && attribute(meta, "content");
  const items = opf.match(/<item\b[^>]*>/gi) ?? [];
  const cover = items.find(t => attribute(t, "properties")?.split(/\s+/).includes("cover-image"))
    ?? items.find(t => id && attribute(t, "id") === id)
    ?? items.find(t => /(?:^|\/)cover\.(?:png|jpe?g|webp)$/i.test(attribute(t, "href") ?? ""));
  const href = cover && attribute(cover, "href");
  if (!href) throw new Error("no cover");
  const resolved = new URL(href, "https://epub.invalid/" + path);
  if (resolved.origin !== "https://epub.invalid") throw new Error("external image");
  return entry(zip, decodeURIComponent(resolved.pathname.slice(1)), 10 * 1024 * 1024);
}

export async function raster(bytes: Uint8Array) {
  const image = sharp(bytes, { limitInputPixels: 24_000_000 });
  const { format } = await image.metadata();
  if (!["jpeg", "webp", "png"].includes(format ?? "")) throw new Error("unsupported cover");
  return image.rotate().resize(720, 640, { fit: "inside", withoutEnlargement: true }).webp({ quality: 83 }).toBuffer();
}
