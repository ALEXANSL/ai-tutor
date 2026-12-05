import "server-only";
import sharp from "sharp";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import { AllPackages } from "mathjax-full/js/input/tex/AllPackages.js";
import { splitCyrillic } from "./board-text";

/** D-157: school formulas on a slide. MathJax turns LaTeX into an SVG of pure paths (no fonts needed
 * on the server) and sharp bakes it into a PNG, so PowerPoint, the PDF and the MP4 show the same thing. */
const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const doc = mathjax.document("", {
  InputJax: new TeX({ packages: AllPackages.filter(p => !["require", "autoload"].includes(p)) }),
  OutputJax: new SVG({ fontCache: "none" }),
});

/** Inches of one TeX "ex" at the board's body size (formulas a little larger than 24 pt text). */
export const EX_INCH = 0.19;
const PIXELS_PER_EX = 40; // ≈ 200 px per inch: sharp on a tablet and in the 1280×720 video

export interface RenderedTex { png: Buffer; w: number; h: number }

/** Renders one formula; throws on a TeX error so the caller can fall back to text. */
export async function renderTex(tex: string, color = "2B2A28", scale = 1): Promise<RenderedTex> {
  const { tex: math } = splitCyrillic(tex);
  if (!math.trim()) throw new Error("empty formula");
  const node = doc.convert(math, { display: true });
  let svg = adaptor.innerHTML(node);
  if (/data-mjx-error|merror/u.test(svg)) throw new Error("TeX error");
  const w = Number(svg.match(/width="([\d.]+)ex"/u)?.[1]), h = Number(svg.match(/height="([\d.]+)ex"/u)?.[1]);
  if (!w || !h) throw new Error("TeX size");
  const pw = Math.ceil(w * PIXELS_PER_EX * scale), ph = Math.ceil(h * PIXELS_PER_EX * scale);
  svg = svg.replace(/currentColor/gu, "#" + color)
    .replace(/width="[\d.]+ex"/u, `width="${pw}"`).replace(/height="[\d.]+ex"/u, `height="${ph}"`)
    .replace(/style="[^"]*"/u, "");
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return { png, w: w * EX_INCH * scale, h: h * EX_INCH * scale };
}
