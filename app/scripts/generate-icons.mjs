// Generates PWA icons (PNG) from the brand mark public/brand/vohnyk.svg
// (brand book v1, docs/brand/brand-book.md) with @napi-rs/canvas.
// Usage: npm run icons   (writes public/icons/*.png)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, Image } from "@napi-rs/canvas";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "public", "icons");
const CREAM = "#FAF6EF";
const svg = readFileSync(join(ROOT, "public", "brand", "vohnyk.svg"));

/** mark: share of the side the mascot takes; tile: "round" (rounded cream tile) or "full" (full-bleed cream). */
function render(size, { mark, tile }) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = CREAM;
  if (tile === "full") ctx.fillRect(0, 0, size, size);
  else {
    const r = size * 0.22;
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, r);
    ctx.fill();
  }
  const img = new Image();
  img.src = svg;
  const s = size * mark;
  ctx.drawImage(img, (size - s) / 2, (size - s) / 2 + size * 0.01, s, s);
  return canvas.toBuffer("image/png");
}

mkdirSync(OUT, { recursive: true });
const files = {
  "icon-192.png": render(192, { mark: 0.82, tile: "round" }),
  "icon-512.png": render(512, { mark: 0.82, tile: "round" }),
  // Maskable: full-bleed background, content inside the 80% safe zone.
  "icon-maskable-512.png": render(512, { mark: 0.62, tile: "full" }),
  "apple-touch-icon.png": render(180, { mark: 0.78, tile: "full" }),
};
for (const [name, data] of Object.entries(files)) {
  writeFileSync(join(OUT, name), data);
  console.warn(`wrote public/icons/${name} (${data.length} bytes)`);
}
