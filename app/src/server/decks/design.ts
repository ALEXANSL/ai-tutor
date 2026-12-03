import "server-only";
import pptxgen from "pptxgenjs";
import sharp from "sharp";
import { fitSlideText } from "./text-layout";
import { type LessonSlidePlan, type SlideDiagram } from "@/lib/lesson-slide-plan";
import { mascotPng, type MascotMood } from "./mascot";
import { commonsPictures, downloadCommonsPicture, normaliseIllustration } from "@/server/studio/illustrations";

/** D-153: the bright deck style of the brand book v1 (docs/brand, 2026-12-03): Unbounded titles,
 * Nunito text from 24 pt, the subject's colour as a top band and accents, pictures over 50–100 % of
 * the slide without rectangular frames, «Вогник» on the cover, question and final slides.
 * Red (#E5484D) is reserved for the alarm button and never used here. */
export const DECK_THEME = {
  display: "Unbounded", font: "Nunito",
  ink: "2B2A28", night: "1B1830", cream: "FAF6EF", white: "FFFFFF",
  coral: "FF7A50", teal: "2EC4B6", lilac: "7C6CF0", sun: "FFC53D", sky: "3BA9FF",
  /** Colour of each subject (brand book «Кольори предметів»); coral when the subject is unknown. */
  subjects: [
    [/математ|алгебр|геометр/iu, "3BA9FF"], [/українськ\S* мов/iu, "F2A900"], [/українськ\S* літ/iu, "FF7A50"],
    [/зарубіжн|світов\S* літ/iu, "7C6CF0"], [/істор/iu, "C0662E"], [/географ|природ/iu, "22A66E"],
    [/англ/iu, "E5487D"], [/німец/iu, "1FA89B"], [/інформат/iu, "7C6CF0"],
  ] as [RegExp, string][],
  /** Light tints for fact cards with dark text. */
  accents: ["FF7A50", "2EC4B6", "7C6CF0", "FFC53D", "3BA9FF"],
};
const T = DECK_THEME;
const W = 13.333, H = 7.5;
type Page = ReturnType<pptxgen["addSlide"]>;
type TextOptions = pptxgen.TextPropsOptions & { display?: boolean };
type SlideText = (value: string, x: number, y: number, w: number, h: number, size: number, options?: TextOptions) => void;
type Slide = LessonSlidePlan["slides"][number];
export function subjectColor(subject = "") { return T.subjects.find(([re]) => re.test(subject))?.[1] ?? T.coral; }
/** White text on dark colours, ink on light ones (sun, gold). */
function textOn(hex: string) {
  const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.3 ? T.ink : T.white;
}

function slideText(page: Page, slide: number): SlideText {
  return (value, x, y, w, h, size, options = {}) => {
    const { display, ...rest } = options;
    const fit = fitSlideText(value, w, h, size, display || options.bold, display);
    if (!fit || x < 0 || y < 0 || x + w > W + 0.001 || y + h > H + 0.001) {
      throw new Error(`Слайд ${slide}: після адаптації макета не вміщується фрагмент «${value.slice(0, 80)}».`);
    }
    const start = options.valign === "top" ? y : options.valign === "bottom" ? y + h - fit.lines.length * fit.lineHeight : y + (h - fit.lines.length * fit.lineHeight) / 2;
    fit.lines.forEach((line, index) => page.addText(line, {
      fontFace: display ? T.display : T.font, color: T.ink, margin: 0, ...rest, ...(display ? { bold: true } : {}), valign: "middle",
      x, y: start + index * fit.lineHeight, w, h: fit.lineHeight, fontSize: fit.fontSize, wrap: false,
    }));
  };
}
const fits = (value: string, w: number, h: number, size: number, display = false) => !value.trim() || !!fitSlideText(value, w, h, size, true, display);

// ---------- pictures (prepared with sharp, baked so every PDF renderer shows the same thing) ----------
const PX = 96; // pixels per inch for baked pictures (1280×720 full screen): sharp on a tablet, and ~48 pictured slides stay under Drive's 10 MB PDF limit
const jpeg = (img: ReturnType<typeof sharp>, quality = 80) => img.jpeg({ quality, mozjpeg: true }).toBuffer();
const data = (bytes: Buffer) => "image/jpeg;base64," + bytes.toString("base64");

/** Fills a w×h inch box with the picture, cropped around its most interesting part. */
async function cover(bytes: Buffer, w: number, h: number, shade?: "bottom" | "left") {
  const pw = Math.round(w * PX), ph = Math.round(h * PX);
  let img = sharp(bytes).resize(pw, ph, { fit: "cover", position: sharp.strategy.attention });
  if (shade) {
    // A soft dark gradient so white words on top stay readable on any picture.
    const gradient = shade === "bottom"
      ? `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0.28" stop-color="#1B1830" stop-opacity="0"/><stop offset="0.62" stop-color="#1B1830" stop-opacity="0.62"/><stop offset="1" stop-color="#1B1830" stop-opacity="0.9"/></linearGradient>`
      : `<linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1B1830" stop-opacity="0.9"/><stop offset="0.5" stop-color="#1B1830" stop-opacity="0.55"/><stop offset="0.8" stop-color="#1B1830" stop-opacity="0"/></linearGradient>`;
    img = sharp(await img.toBuffer()).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}"><defs>${gradient}</defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`) }]);
  }
  return jpeg(img, 76);
}
/** Rounded corners (or a circle) baked onto a known background colour, so no transparency is needed. */
async function rounded(bytes: Buffer, w: number, h: number, background: string, radius: number | "circle", ring?: string) {
  const pw = Math.round(w * PX), ph = Math.round(h * PX);
  const r = radius === "circle" ? Math.min(pw, ph) / 2 : Math.round(radius * PX);
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}"><rect width="${pw}" height="${ph}" rx="${r}" ry="${r}"/></svg>`);
  const cut = await sharp(bytes).resize(pw, ph, { fit: "cover", position: sharp.strategy.attention }).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
  // An optional coloured ring around the picture, baked in as well.
  const t = Math.round(0.09 * PX);
  const edge = ring ? [{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}"><rect x="${t / 2}" y="${t / 2}" width="${pw - t}" height="${ph - t}" rx="${r - t / 2}" ry="${r - t / 2}" fill="none" stroke="#${ring}" stroke-width="${t}"/></svg>`) }] : [];
  return jpeg(sharp(await sharp(cut).composite(edge).png().toBuffer()).flatten({ background: "#" + background }));
}
/** The whole picture without cropping, scaled into the box (for maps, whose labels sit on known points). */
async function contain(bytes: Buffer, w: number, h: number) {
  const out = await sharp(bytes).resize(Math.round(w * PX), Math.round(h * PX), { fit: "inside", withoutEnlargement: false }).toBuffer();
  const meta = await sharp(out).metadata();
  return { bytes: await jpeg(sharp(out)), w: meta.width! / PX, h: meta.height! / PX };
}

// ---------- decoration ----------
const png = (bytes: Buffer) => "image/png;base64," + bytes.toString("base64");
function blob(deck: pptxgen, page: Page, x: number, y: number, d: number, color: string, transparency = 80) {
  page.addShape(deck.ShapeType.ellipse, { x, y, w: d, h: d, fill: { color, transparency }, line: { transparency: 100 } });
}
function pill(deck: pptxgen, page: Page, x: number, y: number, w: number, color: string) {
  page.addShape(deck.ShapeType.roundRect, { x, y, w, h: 0.13, rectRadius: 0.065, fill: { color }, line: { transparency: 100 } });
}
/** The subject colour as a thin band along the top of every slide (brand book). */
function band(deck: pptxgen, page: Page, color: string) {
  page.addShape(deck.ShapeType.rect, { x: 0, y: 0, w: W, h: 0.11, fill: { color }, line: { transparency: 100 } });
}
function counter(deck: pptxgen, page: Page, fit: SlideText, n: number, total: number, dark: boolean) {
  const label = `${n} / ${total}`, w = 0.35 + label.length * 0.1;
  page.addShape(deck.ShapeType.roundRect, { x: W - w - 0.3, y: H - 0.52, w, h: 0.32, rectRadius: 0.16, fill: { color: dark ? T.night : T.white, transparency: dark ? 35 : 10 }, line: { transparency: 100 } });
  fit(label, W - w - 0.3, H - 0.52, w, 0.32, 11, { bold: true, align: "center", color: dark ? T.white : T.ink });
}
async function mascot(page: Page, mood: MascotMood, x: number, y: number, size: number) {
  page.addImage({ data: png(await mascotPng(mood)), x, y, w: size, h: size, altText: "Вогник" });
}
/** A slide that asks the child something: a check, a riddle or a «як думаєш?». */
export const isQuestion = (s: Pick<Slide, "heading" | "takeaway">) =>
  /\?\s*$/u.test(s.heading.trim()) || /^\s*(самоперевірка|перевір себе|загадка|подумай|як думаєш)/iu.test(s.heading);

/** D-147: a graphic explanation drawn with real slide text (steps, a comparison or parts of a
 * whole). D-153: white fact cards with round coloured number badges (brand book), never colour alone. */
function drawDiagram(deck: pptxgen, page: Page, diagram: SlideDiagram, top: number, fit: SlideText, left = 0.6, width = W - 1.2) {
  const items = diagram.items, n = items.length, height = H - 0.75 - top;
  const card = (x: number, y: number, w: number, h: number) => page.addShape(deck.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.3, fill: { color: T.white }, line: { transparency: 100 },
    shadow: { type: "outer", blur: 8, offset: 2, angle: 90, color: "000000", opacity: 0.1 } });
  const badge = (x: number, y: number, label: string, i: number, size: number) => {
    const color = T.accents[i % T.accents.length]!;
    page.addShape(deck.ShapeType.ellipse, { x, y, w: size, h: size, fill: { color }, line: { transparency: 100 } });
    fit(label, x, y, size, size, Math.round(size * 34), { display: true, color: textOn(color), align: "center" });
  };
  if (diagram.layout === "compare") {
    const gap = 1.1, w = (width - gap) / 2;
    items.slice(0, 2).forEach((item, i) => {
      const x = left + i * (w + gap);
      card(x, top + 0.5, w, height - 0.5);
      badge(x + w / 2 - 0.55, top, i === 0 ? "1" : "2", i === 0 ? 0 : 2, 1.1);
      fit(item.title, x + 0.35, top + 1.75, w - 0.7, 1.0, 28, { display: true, valign: "top", align: "center" });
      fit(item.note, x + 0.35, top + 2.85, w - 0.7, height - 3.0, 24, { bold: true, color: "6B6862", valign: "top", align: "center" });
    });
    page.addShape(deck.ShapeType.ellipse, { x: left + w + gap / 2 - 0.55, y: top + height / 2 - 0.3, w: 1.1, h: 1.1, fill: { color: T.night }, line: { color: T.white, width: 4 } });
    fit("VS", left + w + gap / 2 - 0.55, top + height / 2 - 0.3, 1.1, 1.1, 22, { display: true, color: T.sun, align: "center" });
    return;
  }
  const gap = diagram.layout === "steps" ? 0.55 : 0.35, w = (width - gap * (n - 1)) / n;
  const titleSize = n > 3 ? 20 : 24, noteSize = n > 3 ? 18 : 22;
  // A five-column diagram can be too narrow even for ordinary compounds. Give
  // those diagrams full-width rows before attempting to place any text.
  const fitsColumns = items.every(item => fitSlideText(item.title, w - 0.4, 1.1, titleSize, true, true) && fitSlideText(item.note, w - 0.4, height - 2.6, noteSize, true));
  const mark = (index: number) => diagram.layout === "steps" ? String(index + 1) : "★";
  if (!fitsColumns) {
    const rowGap = 0.14, rowHeight = (height - rowGap * (n - 1)) / n;
    items.forEach((item, index) => {
      const y = top + index * (rowHeight + rowGap), size = Math.min(0.66, rowHeight - 0.12);
      card(left, y, width, rowHeight);
      badge(left + 0.2, y + (rowHeight - size) / 2, mark(index), index, size);
      fit(item.title, left + 0.45 + size, y + 0.06, 3.6, rowHeight - 0.12, titleSize, { display: true });
      fit(item.note, left + 4.5 + size, y + 0.06, width - 4.75 - size, rowHeight - 0.12, noteSize, { bold: true, color: "6B6862" });
    });
    return;
  }
  items.forEach((item, i) => {
    const x = left + i * (w + gap), d = Math.min(1.5, w * 0.55);
    card(x, top + d / 2, w, height - d / 2);
    badge(x + (w - d) / 2, top, mark(i), i, d);
    fit(item.title, x + 0.2, top + d + 0.25, w - 0.4, 1.1, titleSize, { display: true, valign: "top", align: "center" });
    fit(item.note, x + 0.2, top + d + 1.4, w - 0.4, height - d - 1.6, noteSize, { bold: true, color: "6B6862", valign: "top", align: "center" });
    if (diagram.layout === "steps" && i < n - 1) {
      page.addShape(deck.ShapeType.chevron, { x: x + w + gap / 2 - 0.18, y: top + height / 2, w: 0.36, h: 0.5, fill: { color: T.night }, line: { transparency: 100 } });
    }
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

/** Picture layouts, used in turn so neighbouring slides never look the same (D-153). */
export type PictureLayout = "full" | "side" | "half" | "poster" | "quiz" | "map";
const ROTATION: PictureLayout[] = ["full", "half", "poster", "side", "half"];
/** Room for [heading w, h, takeaway w, h] in each layout, checked at the smallest allowed sizes. */
const ROOM: Record<PictureLayout, [number, number, number, number]> = {
  full: [11.6, 1.5, 11.6, 1.2], side: [6.0, 2.2, 6.0, 2.6], half: [5.0, 2.4, 5.0, 3.2], poster: [4.9, 2.2, 4.9, 2.9], quiz: [6.4, 1.6, 6.4, 2.6], map: [4.0, 2.2, 4.0, 3.2],
};

/** Chooses the layout of a picture slide: maps keep the whole picture, questions get the quiz
 * look, the rest take turns. Long text moves to a layout with more room. */
export function pictureLayout(slide: Slide, turn: number, previous?: PictureLayout): PictureLayout {
  if (slide.visual?.kind === "map") return "map";
  if (isQuestion(slide) && previous !== "quiz") return "quiz";
  let layout = ROTATION[turn % ROTATION.length]!;
  if (layout === previous) layout = ROTATION[(turn + 1) % ROTATION.length]!;
  // A full-screen picture carries only a short thought; longer text needs a panel of its own.
  if ((layout === "full" || layout === "side") && (slide.takeaway.length > 130 || slide.heading.length > 55)) layout = "half";
  const [hw, hh, tw, th] = ROOM[layout];
  if (!fits(slide.heading, hw, hh, 20, true) || !fits(slide.takeaway, tw, th, 16)) layout = "half";
  return layout;
}

/** Lays out a generated deck. `pictures[i]` holds the stored picture of slide i (ADR-050);
 * a slide without one gets a bold colour layout instead of decorative pictures. */
export async function buildLessonPptx(title: string, plan: LessonSlidePlan, pictures: (Buffer | undefined)[] = [], options: { subject?: string } = {}) {
  const deck = new pptxgen();
  deck.layout = "LAYOUT_WIDE";
  deck.title = title;
  deck.author = "AI-TUTOR";
  const total = plan.slides.length, accent = subjectColor(options.subject ?? title);
  const panels = [accent, T.night, "5B4BD6", "1E7F78"];
  let turn = 0, previous: PictureLayout | undefined, plainTurn = 0;
  const firstPicture = pictures.find((p, i) => p && plan.slides[i]?.visual?.kind !== "map");
  for (const [i, s] of plan.slides.entries()) {
    const page = deck.addSlide();
    page.background = { color: T.cream };
    const fit = slideText(page, i + 1);
    const bytes = pictures[i];
    const visual = s.visual;
    const last = i === total - 1 && total > 2;
    const credit = visual?.kind === "photo" ? "Фото · " + (visual.credit ?? "") : visual?.credit ?? "";
    const creditLine = (dark: boolean, x = 0.45, w = 9.5) => {
      let line = credit.replace(/\s·\shttps?:\/\/\S+$/u, "").trim();
      // A long licence credit is shortened rather than ever failing the slide; the full one stays in the notes.
      while (line.length > 12 && !fits(line, w, 0.26, 9)) line = line.slice(0, Math.floor(line.length * 0.8)).trimEnd() + "…";
      if (bytes && line && fits(line, w, 0.26, 9)) fit(line, x, H - 0.4, w, 0.26, 9, {
        color: dark ? "E9EEF0" : "6B6862",
        ...(visual?.kind === "photo" && visual.sourceUrl ? { hyperlink: { url: visual.sourceUrl } } : {}),
      });
    };
    const notes = () => page.addNotes([s.narration, ...(visual?.kind === "photo" && bytes ? [[visual.credit, visual.sourceUrl].filter(Boolean).join(" · ")] : [])].join("\n\n"));

    if (s.cover) {
      // Cover: the lesson's first picture across the screen, the title large, Вогник says hello.
      if (firstPicture) page.addImage({ data: data(await cover(firstPicture, W, H, "left")), x: 0, y: 0, w: W, h: H });
      else { page.background = { color: T.night }; blob(deck, page, 9.4, -1.2, 5, accent, 55); blob(deck, page, -1.4, 5.0, 3.6, T.lilac, 55); }
      band(deck, page, accent);
      const chip = options.subject ? `${options.subject.slice(0, 30)}` : "Урок";
      const cw = Math.min(5.5, 0.6 + chip.length * 0.16);
      page.addShape(deck.ShapeType.roundRect, { x: 0.8, y: 0.85, w: cw, h: 0.56, rectRadius: 0.28, fill: { color: accent }, line: { transparency: 100 } });
      fit(chip, 0.8, 0.85, cw, 0.56, 18, { bold: true, color: textOn(accent), align: "center" });
      fit(s.heading, 0.8, 1.75, 8.6, 3.4, 50, { display: true, color: T.white, valign: "top" });
      await mascot(page, "wow", 0.6, 4.85, 2.3);
      page.addShape(deck.ShapeType.wedgeRoundRectCallout, { x: 3.05, y: 5.45, w: 3.9, h: 0.95, fill: { color: T.white }, line: { transparency: 100 } });
      fit("Вирушаймо!", 3.25, 5.5, 3.5, 0.85, 26, { bold: true, align: "center" });
      page.addNotes(s.narration);
      continue;
    }

    if (s.visualType === "diagram" && s.diagram && s.diagram.items.length >= 2) {
      // Diagram: the title on the cream page, fact cards with round badges; D-153 (Alex 2026-12-03,
      // "a picture on every slide"): the topic's picture fills a column on the left, edge to edge.
      const pw = bytes ? 4.0 : 0, left = pw + 0.6, width = W - left - 0.6;
      if (bytes) page.addImage({ data: data(await cover(bytes, pw, H)), x: 0, y: 0, w: pw, h: H, altText: s.caption });
      band(deck, page, accent);
      blob(deck, page, W - 2.0, -1.3, 3.2, accent, 82);
      pill(deck, page, left, 0.5, 1.0, accent);
      fit(s.heading, left, 0.72, width - 0.8, 1.05, 32, { display: true });
      fit(s.takeaway, left, 1.8, width, 0.75, 24, { bold: true, color: "6B6862" });
      drawDiagram(deck, page, s.diagram, 2.75, fit, left, width);
      creditLine(true, 0.2, Math.max(0.5, pw - 0.3));
      counter(deck, page, fit, i + 1, total, false);
      notes();
      continue;
    }

    if (!bytes) {
      // No picture: a bold colour poster with the thought in large type, Вогник on questions and the end.
      const color = panels[plainTurn++ % panels.length]!, ink = textOn(color);
      page.background = { color };
      blob(deck, page, W - 3.0, -1.4, 4.4, T.white, 85);
      blob(deck, page, -1.2, H - 2.1, 3.0, T.white, 88);
      const mood: MascotMood | undefined = last ? "joy" : isQuestion(s) ? "think" : undefined;
      if (mood) await mascot(page, mood, W - 4.0, 2.2, 3.4);
      const tw = mood ? 8.2 : 11.6;
      pill(deck, page, 0.85, 1.0, 1.2, ink === T.white ? T.sun : T.night);
      fit(s.heading, 0.85, 1.3, tw, 2.3, 44, { display: true, color: ink, valign: "bottom" });
      fit(s.takeaway, 0.85, 3.85, tw, 2.9, 30, { bold: true, color: ink, valign: "top" });
      counter(deck, page, fit, i + 1, total, ink === T.white);
      notes();
      continue;
    }

    const layout = pictureLayout(s, turn++, previous);
    previous = layout;
    const panel = panels[turn % panels.length]!, ink = textOn(panel);

    if (layout === "full" || layout === "side") {
      // The picture fills the whole screen; a soft dark gradient carries the white words.
      const full = layout === "full";
      page.addImage({ data: data(await cover(bytes, W, H, full ? "bottom" : "left")), x: 0, y: 0, w: W, h: H, altText: s.caption });
      band(deck, page, accent);
      if (full) {
        pill(deck, page, 0.8, 4.0, 1.1, accent);
        fit(s.heading, 0.8, 4.2, 11.6, 1.5, 40, { display: true, color: T.white, valign: "bottom" });
        fit(s.takeaway, 0.8, 5.8, 11.6, 1.2, 26, { bold: true, color: T.white, valign: "top" });
      } else {
        pill(deck, page, 0.8, 1.2, 1.1, accent);
        fit(s.heading, 0.8, 1.45, 6.0, 2.2, 38, { display: true, color: T.white, valign: "bottom" });
        fit(s.takeaway, 0.8, 3.9, 6.0, 2.6, 26, { bold: true, color: T.white, valign: "top" });
      }
      if (last) await mascot(page, "joy", W - 2.9, H - 3.2, 2.5);
      creditLine(true);
      counter(deck, page, fit, i + 1, total, true);
    } else if (layout === "half") {
      // The picture fills more than half, edge to edge; the rest is a coloured panel.
      const pictureLeft = turn % 2 === 0, pw = 7.4, px = pictureLeft ? 0 : W - pw, tx = pictureLeft ? pw + 0.45 : 0.55, tw = W - pw - 1.0;
      page.background = { color: panel };
      page.addImage({ data: data(await cover(bytes, pw, H)), x: px, y: 0, w: pw, h: H, altText: s.caption });
      band(deck, page, accent);
      blob(deck, page, pictureLeft ? W - 2.2 : pw - 3.0, -1.4, 3.2, T.white, 86);
      pill(deck, page, tx, 1.0, 1.0, ink === T.white ? T.sun : T.night);
      fit(s.heading, tx, 1.25, tw, 2.4, 32, { display: true, color: ink, valign: "bottom" });
      fit(s.takeaway, tx, 3.85, tw, 3.2, 24, { bold: true, color: ink, valign: "top" });
      if (last) await mascot(page, "joy", pictureLeft ? W - 2.3 : pw - 2.3, H - 2.3, 1.9);
      creditLine(false, px + 0.3, pw - 0.6);
      counter(deck, page, fit, i + 1, total, ink === T.white);
    } else if (layout === "poster") {
      // Cream page, a big rounded picture and the title on a coloured sticker beside it.
      blob(deck, page, -1.7, -1.9, 5.4, accent, 80);
      blob(deck, page, W - 2.3, H - 2.5, 3.8, T.teal, 80);
      const iw = 7.6, ih = 6.5, ix = 0.45, iy = 0.5;
      page.addImage({ data: data(await rounded(bytes, iw, ih, T.cream, 0.45)), x: ix, y: iy, w: iw, h: ih, altText: s.caption });
      band(deck, page, accent);
      const sx = ix + iw + 0.3, sw = W - sx - 0.45;
      page.addShape(deck.ShapeType.roundRect, { x: sx, y: 0.85, w: sw, h: 2.6, rectRadius: 0.3, fill: { color: panel }, line: { transparency: 100 }, rotate: -1.5,
        shadow: { type: "outer", blur: 8, offset: 3, angle: 90, color: "000000", opacity: 0.22 } });
      fit(s.heading, sx + 0.25, 1.05, sw - 0.5, 2.2, 28, { display: true, color: ink });
      fit(s.takeaway, sx + 0.1, 3.75, sw - 0.2, 2.9, 24, { bold: true, valign: "top" });
      if (last) await mascot(page, "joy", W - 2.0, H - 2.1, 1.7);
      creditLine(false, ix, iw);
      counter(deck, page, fit, i + 1, total, false);
    } else if (layout === "quiz") {
      // A question: lilac page, a round picture, Вогник thinking and the question in a speech bubble.
      page.background = { color: "5B4BD6" };
      band(deck, page, accent);
      blob(deck, page, W - 2.6, H - 2.4, 3.6, T.white, 88);
      const d = 4.86;
      page.addImage({ data: data(await rounded(bytes, d, d, "5B4BD6", "circle", T.sun)), x: 0.52, y: 1.67, w: d, h: d, altText: s.caption });
      await mascot(page, "think", 3.9, 0.35, 1.9);
      const bx = 5.9, bw = W - bx - 0.5;
      page.addShape(deck.ShapeType.wedgeRoundRectCallout, { x: bx, y: 0.8, w: bw, h: 2.3, fill: { color: T.white }, line: { transparency: 100 } });
      fit(s.heading, bx + 0.3, 0.95, bw - 0.6, 1.85, 30, { display: true });
      fit(s.takeaway, bx + 0.1, 3.5, bw - 0.2, 2.9, 26, { bold: true, color: T.white, valign: "top" });
      creditLine(true);
      counter(deck, page, fit, i + 1, total, true);
    } else {
      // Map: the whole map (labels sit on known points), text on a coloured side panel.
      page.background = { color: panel };
      band(deck, page, accent);
      const box = await contain(bytes, 8.3, 6.6);
      const ix = 0.45 + (8.3 - box.w) / 2, iy = 0.45 + (6.6 - box.h) / 2, w = box.w, h = box.h;
      page.addShape(deck.ShapeType.roundRect, { x: ix - 0.1, y: iy - 0.1, w: w + 0.2, h: h + 0.2, rectRadius: 0.2, fill: { color: T.white }, line: { transparency: 100 },
        shadow: { type: "outer", blur: 10, offset: 4, angle: 90, color: "000000", opacity: 0.3 } });
      page.addImage({ data: data(box.bytes), x: ix, y: iy, w, h, altText: s.caption });
      // ADR-051: map labels are slide text next to each marker, never letters inside the picture.
      const placed: { x: number; y: number; w: number; h: number }[] = [];
      for (const label of visual?.kind === "map" ? visual.labels ?? [] : []) {
        const lw = Math.min(2.8, 0.3 + label.name.length * 0.12), lh = 0.38;
        const dx = ix + label.x * w, dy = iy + label.y * h;
        const lx = dx + 0.16 + lw <= ix + w ? dx + 0.16 : Math.max(ix, dx - 0.16 - lw);
        let ly = Math.min(Math.max(dy - lh / 2, iy), iy + h - lh);
        const hits = (y: number) => placed.some(b => lx < b.x + b.w && b.x < lx + lw && y < b.y + b.h && b.y < y + lh);
        for (const step of [0.4, -0.4, 0.8, -0.8]) { if (!hits(ly)) break; const next = ly + step; if (next >= iy && next + lh <= iy + h && !hits(next)) ly = next; }
        placed.push({ x: lx, y: ly, w: lw, h: lh });
        page.addShape(deck.ShapeType.roundRect, { x: lx, y: ly, w: lw, h: lh, rectRadius: 0.19, fill: { color: T.white, transparency: 5 }, line: { color: accent, width: 1.5 } });
        fit(label.name, lx, ly, lw, lh, 14, { bold: true, align: "center" });
      }
      const tx = 9.15, tw = W - tx - 0.4;
      pill(deck, page, tx, 0.95, 1.0, ink === T.white ? T.sun : T.night);
      fit(s.heading, tx, 1.2, tw, 2.3, 28, { display: true, color: ink, valign: "bottom" });
      fit(s.takeaway, tx, 3.75, tw, 3.2, 22, { bold: true, color: ink, valign: "top" });
      creditLine(ink === T.white, 0.45, 8.3);
      counter(deck, page, fit, i + 1, total, ink === T.white);
    }
    notes();
  }
  return Buffer.from(await deck.write({ outputType: "nodebuffer" }) as Buffer);
}
