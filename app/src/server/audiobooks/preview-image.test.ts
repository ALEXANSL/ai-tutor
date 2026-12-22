import { expect, it } from "vitest";
import { PDFDocument, rgb } from "pdf-lib";
import { strToU8, zipSync } from "fflate";
import sharp from "sharp";
import { epubImage, firstPage, raster } from "./preview-image";

it.each([false, true])("renders the first slide, never the second, with range reads %s", async partial => {
  const doc = await PDFDocument.create();
  for (const color of [rgb(0, 0, 1), rgb(1, 0, 0)]) {
    const page = doc.addPage([960, 540]);
    page.drawRectangle({ width: 960, height: 540, color });
  }
  if (partial) await doc.attach(new Uint8Array(600000).map((_, i) => i % 251), "attachment.dat");
  const pdf = await doc.save({ useObjectStreams: false });
  const bytes = partial ? new Uint8Array([...pdf.slice(0, -1), ...new Uint8Array(300000).fill(32), 10]) : pdf;
  const preview = await firstPage(async (start, end) => ({
    bytes: bytes.slice(start, end + 1), start: partial ? start : null, total: partial ? bytes.length : null,
  }));
  const image = sharp(preview);
  expect(await image.metadata()).toMatchObject({ width: 720, height: 405, format: "webp" });
  const pixel = await image.resize(1, 1).raw().toBuffer();
  expect(pixel[2]).toBeGreaterThan(240);
  expect(pixel[0]).toBeLessThan(15);
});

it.each([2, 3])("uses the declared EPUB %i image instead of the first illustration", async version => {
  const cover = await sharp({ create: { width: 600, height: 960, channels: 3, background: "green" } }).png().toBuffer();
  const zip = zipSync({
    "META-INF/container.xml": strToU8('<rootfile full-path="OPS/book.opf"/>'),
    "OPS/book.opf": strToU8('<package>' + (version === 2 ? '<meta name="cover" content="art"/>' : "") +
      '<item id="logo" href="logo.jpg"/><item id="art" href="../Images/front%20page.png" ' +
      (version === 3 ? 'properties="cover-image"' : "") + '/></package>'),
    "Images/front page.png": cover,
  });
  expect(await sharp(await raster(epubImage(zip))).metadata()).toMatchObject({ width: 400, height: 640, format: "webp" });
});
it("does not treat an unrelated EPUB picture as its cover", () => {
  expect(() => epubImage(zipSync({ "META-INF/container.xml": strToU8('<rootfile full-path="book.opf"/>'),
    "book.opf": strToU8('<item id="logo" href="logo.png"/>') }))).toThrow("no cover");
});
