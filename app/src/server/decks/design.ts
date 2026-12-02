import "server-only";
import pptxgen from "pptxgenjs";
import sharp from "sharp";
import { fitSlideText } from "./text-layout";
import { type LessonSlidePlan, type SlideDiagram } from "@/lib/lesson-slide-plan";
import { commonsPictures, downloadCommonsPicture, normaliseIllustration } from "@/server/studio/illustrations";

const palette = { ink: "243C42", teal: "237F79", coral: "FF7A50", mint: "2EC4B6", lilac: "7C6CF0", card: "FFFFFF" };
type Page = ReturnType<pptxgen["addSlide"]>;
type SlideText = (value: string, x: number, y: number, w: number, h: number, size: number, options?: pptxgen.TextPropsOptions) => void;

function slideText(page: Page, slide: number): SlideText {
  return (value, x, y, w, h, size, options = {}) => {
    const fit = fitSlideText(value, w, h, size, options.bold);
    if (!fit || x < 0 || y < 0 || x + w > 13.334 || y + h > 7.5) {
      throw new Error(`Слайд ${slide}: після адаптації макета не вміщується фрагмент «${value.slice(0, 80)}».`);
    }
    const start = options.valign === "top" ? y : y + (h - fit.lines.length * fit.lineHeight) / 2;
    fit.lines.forEach((line, index) => page.addText(line, {
      fontFace: "Arial", color: palette.ink, margin: 0, ...options, valign: "middle",
      x, y: start + index * fit.lineHeight, w, h: fit.lineHeight, fontSize: fit.fontSize, wrap: false,
    }));
  };
}

/** D-147: a graphic explanation drawn with real slide text (steps, a comparison or parts of a
 * whole). Colours from docs/04 tokens; each part also has a number or title, never colour alone. */
function drawDiagram(deck: pptxgen, page: Page, diagram: SlideDiagram, top: number, fit: SlideText) {
  const items = diagram.items, n = items.length, left = 0.68, width = 11.97, height = 6.55 - top;
  const accents = [palette.coral, palette.mint, palette.lilac, palette.teal, palette.coral];
  const box = (x: number, y: number, w: number, h: number, accent: string) => {
    page.addShape(deck.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.12, fill: { color: palette.card }, line: { color: accent, width: 2.5 } });
    page.addShape(deck.ShapeType.rect, { x: x + 0.25, y: y + 0.18, w: 0.7, h: 0.08, fill: { color: accent }, line: { transparency: 100 } });
  };
  const words = (value: string, x: number, y: number, w: number, h: number, size: number, bold = false, align: "left" | "center" = "left") =>
    fit(value, x, y, w, h, size, { bold, valign: "top", align });
  if (diagram.layout === "compare") {
    const gap = 0.9, w = (width - gap) / 2;
    items.slice(0, 2).forEach((item, i) => {
      const x = left + i * (w + gap);
      box(x, top, w, height, accents[i]!);
      words(item.title, x + 0.3, top + 0.45, w - 0.6, 0.9, 28, true);
      words(item.note, x + 0.3, top + 1.45, w - 0.6, height - 1.7, 20);
    });
    page.addText("≠", { x: left + w, y: top + height / 2 - 0.45, w: gap, h: 0.9, fontFace: "Aptos", fontSize: 40, bold: true, color: palette.teal, align: "center", valign: "middle", margin: 0 });
    return;
  }
  const gap = diagram.layout === "steps" ? 0.55 : 0.3, w = (width - gap * (n - 1)) / n;
  const heading = (item: SlideDiagram["items"][number], index: number) => diagram.layout === "steps" ? `${index + 1}. ${item.title}` : item.title;
  const titleSize = n > 3 ? 20 : 24, noteSize = n > 3 ? 17 : 20;
  // A five-column diagram can be too narrow even for ordinary compounds. Give
  // those diagrams full-width rows before attempting to place any text.
  const fitsColumns = items.every((item, index) =>
    fitSlideText(heading(item, index), w - 0.44, 1.1, titleSize, true) &&
    fitSlideText(item.note, w - 0.44, height - 1.8, noteSize));
  if (!fitsColumns) {
    const rowGap = 0.10, rowHeight = (height - rowGap * (n - 1)) / n;
    items.forEach((item, index) => {
      const y = top + index * (rowHeight + rowGap);
      page.addShape(deck.ShapeType.roundRect, { x: left, y, w: width, h: rowHeight, fill: { color: palette.card }, line: { color: accents[index % accents.length]!, width: 1.5 } });
      fit(heading(item, index), left + 0.22, y + 0.06, 3.95, rowHeight - 0.12, titleSize, { bold: true });
      fit(item.note, left + 4.36, y + 0.06, width - 4.60, rowHeight - 0.12, noteSize);
    });
    return;
  }
  items.forEach((item, i) => {
    const x = left + i * (w + gap);
    box(x, top, w, height, accents[i]!);
    words(heading(item, i), x + 0.22, top + 0.45, w - 0.44, 1.1, titleSize, true);
    words(item.note, x + 0.22, top + 1.6, w - 0.44, height - 1.8, noteSize);
    if (diagram.layout === "steps" && i < n - 1) page.addText("→", { x: x + w, y: top + height / 2 - 0.35, w: gap, h: 0.7, fontFace: "Aptos", fontSize: 30, bold: true, color: palette.teal, align: "center", valign: "middle", margin: 0 });
  });
}
type Picture = { bytes: Buffer; credit: string };
export async function slidePicture(query: string): Promise<Picture | undefined> {
  if (!query.trim()) return;
  try {
    const matches = await commonsPictures(query);
    const image = matches.find(p => /^(public domain|cc0|cc by(?:-sa)? [\d.]+)$/i.test(p.license));
    if (!image) return;
    const bytes = await normaliseIllustration(await downloadCommonsPicture(image.url));
    return { bytes, credit: [image.title, image.credit, image.license, image.sourceUrl].filter(Boolean).join(" · ") };
  } catch { return; } // The slide then keeps a text-only layout.
}

/** Lays out a generated deck. `pictures[i]` holds the stored picture of slide i (ADR-050);
 * a slide without one gets a wide text layout instead of decorative shapes. */
export async function buildLessonPptx(title: string, plan: LessonSlidePlan, pictures: (Buffer | undefined)[] = []) {
  const deck = new pptxgen();
  deck.layout = "LAYOUT_WIDE";
  deck.title = title;
  deck.author = "ШІ-Репетитор";
  for (const [i, s] of plan.slides.entries()) {
    const page = deck.addSlide();
    page.background = { color: "FAF6EB" };
    const fit = slideText(page, i + 1);
    const text = (value: string, x: number, y: number, w: number, h: number, size: number, bold = false) =>
      fit(value, x, y, w, h, size, { bold });
    // D-147: up to ~48 micro-slides must stay under Google Drive's 10 MB PDF export limit.
    const bytes = pictures[i] && await sharp(pictures[i]).resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    const visual = s.visual;
    if (s.cover) {
      page.background = { color: palette.ink };
      page.addShape(deck.ShapeType.rect, { x: 0.88, y: 1.54, w: 1.15, h: 0.1, fill: { color: "67D4C2" }, line: { transparency: 100 } });
      fit(s.heading, 0.88, 2, 11.35, 3.65, 54, { bold: true, color: "FAF6EB" });
      page.addNotes(s.narration);
      continue;
    }
    if (s.visualType === "diagram" && s.diagram && s.diagram.items.length >= 2) {
      page.addShape(deck.ShapeType.rect, { x: 0.68, y: 0.5, w: 0.85, h: 0.09, fill: { color: palette.teal }, line: { transparency: 100 } });
      text(s.heading, 0.68, 0.7, 11.9, 0.95, 32, true);
      text(s.takeaway, 0.68, 1.7, 11.9, 0.85, 20);
      drawDiagram(deck, page, s.diagram, 2.75, fit);
      if (s.caption.trim()) text(s.caption, 0.68, 6.68, 10.9, 0.4, 13);
    } else if (bytes) {
      const visualLeft = i % 2 === 1;
      const x = visualLeft ? 0.55 : 6.62;
      const tx = visualLeft ? 7.02 : 0.68;
      page.addShape(deck.ShapeType.rect, { x: tx, y: 0.75, w: 0.85, h: 0.09, fill: { color: palette.teal }, line: { transparency: 100 } });
      text(s.heading, tx, 1.04, 5.56, 1.65, 36, true);
      text(s.takeaway, tx, 2.96, 5.56, 2.72, 23);
      page.addShape(deck.ShapeType.roundRect, { x, y: 0.75, w: 6.1, h: 5.43, fill: { color: "EBEFE3" }, line: { transparency: 100 } });
      const { width, height } = await sharp(bytes).metadata();
      const scale = Math.min(5.95 / width!, 5.28 / height!);
      const w = width! * scale, h = height! * scale;
      const ix = x + (6.1-w)/2, iy = 0.75 + (5.43-h)/2;
      page.addImage({ data: "image/jpeg;base64," + bytes.toString("base64"), x: ix, y: iy, w, h, altText: s.caption });
      // ADR-051: map labels are slide text next to each marker, never letters inside the picture.
      const placed: { x: number; y: number; w: number; h: number }[] = [];
      for (const label of visual?.kind === "map" ? visual.labels ?? [] : []) {
        const lw = Math.min(2.8, 0.25 + label.name.length * 0.12), lh = 0.36;
        const dx = ix + label.x * w, dy = iy + label.y * h;
        const lx = dx + 0.16 + lw <= ix + w ? dx + 0.16 : Math.max(ix, dx - 0.16 - lw);
        let ly = Math.min(Math.max(dy - lh / 2, iy), iy + h - lh);
        const hits = (y: number) => placed.some(b => lx < b.x + b.w && b.x < lx + lw && y < b.y + b.h && b.y < y + lh);
        for (const step of [0.4, -0.4, 0.8, -0.8]) { if (!hits(ly)) break; const next = ly + step; if (next >= iy && next + lh <= iy + h && !hits(next)) ly = next; }
        placed.push({ x: lx, y: ly, w: lw, h: lh });
        fit(label.name, lx, ly, lw, lh, 14, { bold: true, align: "center", fill: { color: "FFFFFF", transparency: 12 } });
      }
      text(s.caption, x, 6.18, 6.1, 0.56, 14);
      const label = visual?.kind === "photo" ? "Фото · " + (visual.credit ?? "") : visual?.credit ?? "";
      if (label.trim()) fit(label.replace(/\s·\shttps?:\/\/\S+$/u, ""), 0.65, 6.95, 10.5, 0.3, 9, {
        ...(visual?.kind === "photo" && visual.sourceUrl ? { hyperlink: { url: visual.sourceUrl } } : {}),
      });
    } else {
      page.addShape(deck.ShapeType.rect, { x: 0.68, y: 0.75, w: 0.85, h: 0.09, fill: { color: palette.teal }, line: { transparency: 100 } });
      text(s.heading, 0.68, 1.04, 11.9, 1.5, 38, true);
      text(s.takeaway, 0.68, 2.8, 11.9, 3.4, 26);
    }
    text(String(i+1) + " / " + plan.slides.length, 11.76, 6.96, 0.97, 0.3, 11);
    page.addNotes([s.narration, ...(visual?.kind === "photo" && bytes ? [[visual.credit, visual.sourceUrl].filter(Boolean).join(" · ")] : [])].join("\n\n"));
  }
  return Buffer.from(await deck.write({ outputType: "nodebuffer" }) as Buffer);
}
