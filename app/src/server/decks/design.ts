import "server-only";
import pptxgen from "pptxgenjs";
import sharp from "sharp";
import { fitSlideText, measuredWidth } from "./text-layout";
import { EXACT_LAYOUTS, diagramNumber, type LessonSlidePlan, type SlideDiagram, type SlideExample } from "@/lib/lesson-slide-plan";
import { quizLetters, type SlideQuiz } from "@/lib/slide-quiz";
import { splitChoices, type Choices } from "@/lib/choice-options";
import { splitTable, type TextTable } from "@/lib/text-table";
import { splitDialogue, withoutBrokenTail, type DialogueTurn } from "@/lib/dialogue-turns";
import { listLines } from "@/lib/list-lines";
import { codeRuns, highlightParts, htmlPreview, looksLikeHtml, type CodeTone, type HtmlPreview } from "@/lib/code-example";
import { channelHandle, type DeckVoiceOptions } from "@/lib/deck-opening";
import type { SketchLabel } from "./math/sketch";
import { mascotPng, type MascotMood } from "./mascot";
import { articlePicture, commonsPictures, objectPictures, downloadCommonsPicture, normaliseIllustration } from "@/server/studio/illustrations";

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
type SlideText = (value: string, x: number, y: number, w: number, h: number, size: number | Role, options?: TextOptions) => void;
/** D-155 (Alex 2026-12-04: "sizes jump as if frightened"): one type scale for the whole deck. Every
 * heading of a deck has one size, every text one size, and so on. A deck whose longest text needs a
 * smaller size gets that size on every slide alike (down to the floor), so sizes never jump between
 * slides; only a rare outlier below the floor shrinks on its own. */
export const TYPE_SCALE = { title: 50, heading: 32, body: 24, cardTitle: 24, cardNote: 22, label: 16 } as const;
export type Role = keyof typeof TYPE_SCALE;
const FLOOR: Record<Role, number> = { title: 40, heading: 26, body: 20, cardTitle: 20, cardNote: 18, label: 13 };
type Sizes = Record<Role, number>;
/** While measuring, the size each role needs on each slide is recorded instead of drawing. */
interface Pass { sizes: Sizes; need?: Partial<Sizes> }
/** The deck's sizes: the largest size at which every text of a role fits, but not below its floor. */
export function deckSizes(need: Partial<Sizes>): Sizes {
  return Object.fromEntries(Object.entries(TYPE_SCALE).map(([role, size]) =>
    [role, Math.max(FLOOR[role as Role], Math.min(size, need[role as Role] ?? size))])) as Sizes;
}
type Slide = LessonSlidePlan["slides"][number];
export function subjectColor(subject = "") { return T.subjects.find(([re]) => re.test(subject))?.[1] ?? T.coral; }
/** White text on dark colours, ink on light ones (sun, gold). */
function textOn(hex: string) {
  const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.3 ? T.ink : T.white;
}

function slideText(page: Page, slide: number, pass: Pass): SlideText {
  return (value, x, y, w, h, size, options = {}) => {
    const { display, ...rest } = options;
    const role = typeof size === "string" ? size : undefined;
    const preferred = role ? pass.sizes[role] : size as number;
    const measured = fitSlideText(value, w, h, preferred, display || options.bold, display);
    if (pass.need) {
      if (role && value.trim()) pass.need[role] = Math.min(pass.need[role] ?? Infinity, measured?.fontSize ?? FLOOR[role]);
      return;
    }
    // 2026-12-14 (Alex: the studio must never stop on a layout): a box that leaves the slide is moved
    // back onto it, and text that still does not fit is rescued instead of failing the whole deck.
    if (x < 0 || y < 0 || x + w > W + 0.001 || y + h > H + 0.001) {
      w = Math.min(w, W); h = Math.min(h, H);
      x = Math.min(Math.max(x, 0), W - w); y = Math.min(Math.max(y, 0), H - h);
    }
    const fit = measured ?? rescueText(value, w, h, preferred, display);
    if (!measured) console.warn(`deck layout: slide ${slide} text rescued: «${value.slice(0, 80)}»`);
    const start = options.valign === "top" ? y : options.valign === "bottom" ? y + h - fit.lines.length * fit.lineHeight : y + (h - fit.lines.length * fit.lineHeight) / 2;
    fit.lines.forEach((line, index) => page.addText(line, {
      fontFace: display ? T.display : T.font, color: T.ink, margin: 0, ...rest, ...(display ? { bold: true } : {}), valign: "middle",
      x, y: start + index * fit.lineHeight, w, h: fit.lineHeight, fontSize: fit.fontSize, wrap: false,
    }));
  };
}
/** Last resort for text that does not fit its box even at the smallest size: the smallest readable
 * size in the box, and if even that is too long, the words that fit with «…». Never throws. */
export function rescueText(value: string, w: number, h: number, preferred: number, display = false) {
  const small = Math.min(preferred, 6);
  const whole = fitSlideText(value, w, h, small, true, display);
  if (whole) return whole;
  const words = value.trim().split(/\s+/u);
  for (let n = words.length - 1; n >= 1; n--) {
    const cut = fitSlideText(words.slice(0, n).join(" ") + "…", w, h, small, true, display);
    if (cut) return cut;
  }
  const lineHeight = small * (display ? 1.22 : 1.28) / 72;
  return { lines: ["…"], fontSize: small, lineHeight };
}
export const fits = (value: string, w: number, h: number, size: number, display = false) => !value.trim() || !!fitSlideText(value, w, h, size, true, display);
/** True when the text fits at exactly this size, without any shrinking (D-155). */
const fitsAt = (value: string, w: number, h: number, size: number, display = false) => !value.trim() || fitSlideText(value, w, h, size, true, display)?.fontSize === size;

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
async function contain(bytes: Buffer, w: number, h: number, sizeOnly = false) {
  if (sizeOnly) {
    const meta = await sharp(bytes).metadata(), scale = Math.min(w * PX / meta.width!, h * PX / meta.height!);
    return { bytes: Buffer.alloc(0), w: Math.round(meta.width! * scale) / PX, h: Math.round(meta.height! * scale) / PX };
  }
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
async function drawMascot(page: Page, mood: MascotMood, x: number, y: number, size: number) {
  page.addImage({ data: png(await mascotPng(mood)), x, y, w: size, h: size, altText: "Вогник" });
}
/** A slide that asks the child something: a check, a riddle or a «як думаєш?». */
/** The line under the heading says the same words again: once is enough. */
const repeats = (s: Pick<Slide, "heading" | "takeaway">) => { const words = (t: string) => t.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim(); return words(s.heading) === words(s.takeaway); };
export const isQuestion = (s: Pick<Slide, "heading" | "takeaway">) =>
  /\?\s*$/u.test(s.heading.trim()) || /^\s*(самоперевірка|перевір себе|загадка|подумай|як думаєш)/iu.test(s.heading);

/** D-147: a graphic explanation drawn with real slide text (steps, a comparison or parts of a
 * whole). D-153: white fact cards with round coloured number badges (brand book), never colour alone. */
/** Columns only when every card's text fits them at the full scale; otherwise full-width rows, so
 * the cards never shrink their own text (checked at the scale, so both passes decide alike). */
function diagramColumnsFit(diagram: SlideDiagram, top: number, width: number) {
  const n = diagram.items.length, height = H - 0.75 - top;
  if (diagram.layout === "compare" || EXACT_LAYOUTS.has(diagram.layout)) return true;
  const w = (width - (diagram.layout === "steps" ? 0.55 : 0.35) * (n - 1)) / n, d = Math.min(1.1, w * 0.5);
  return diagram.items.every(item => fitsAt(item.title, w - 0.4, 0.85, TYPE_SCALE.cardTitle, true) && fitsAt(item.note, w - 0.4, height - d - 1.25, TYPE_SCALE.cardNote));
}
function drawDiagram(deck: pptxgen, page: Page, diagram: SlideDiagram, top: number, fit: SlideText, left = 0.6, width = W - 1.2) {
  const items = diagram.items, n = items.length, height = H - 0.75 - top;
  const card = (x: number, y: number, w: number, h: number) => page.addShape(deck.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.3, fill: { color: T.white }, line: { transparency: 100 },
    shadow: { type: "outer", blur: 8, offset: 2, angle: 90, color: "000000", opacity: 0.1 } });
  const badge = (x: number, y: number, label: string, i: number, size: number) => {
    const color = T.accents[i % T.accents.length]!;
    page.addShape(deck.ShapeType.ellipse, { x, y, w: size, h: size, fill: { color }, line: { transparency: 100 } });
    fit(label, x, y, size, size, Math.round(size * 34), { display: true, color: textOn(color), align: "center" });
  };
  if (EXACT_LAYOUTS.has(diagram.layout)) {
    card(left, top, width, height);
    if (diagram.layout === "bars") drawBars(deck, page, items, top, height, fit, left, width);
    else drawScale(deck, page, items, top, height, fit, left, width);
    return;
  }
  if (diagram.layout === "compare") {
    const gap = 1.1, w = (width - gap) / 2;
    items.slice(0, 2).forEach((item, i) => {
      const x = left + i * (w + gap);
      card(x, top + 0.5, w, height - 0.5);
      badge(x + w / 2 - 0.55, top, i === 0 ? "1" : "2", i === 0 ? 0 : 2, 1.1);
      fit(item.title, x + 0.35, top + 1.35, w - 0.7, 0.9, "cardTitle", { display: true, valign: "top", align: "center" });
      fit(item.note, x + 0.35, top + 2.3, w - 0.7, height - 2.45, "cardNote", { bold: true, color: "6B6862", valign: "top", align: "center" });
    });
    page.addShape(deck.ShapeType.ellipse, { x: left + w + gap / 2 - 0.55, y: top + height / 2 - 0.3, w: 1.1, h: 1.1, fill: { color: T.night }, line: { color: T.white, width: 4 } });
    fit("VS", left + w + gap / 2 - 0.55, top + height / 2 - 0.3, 1.1, 1.1, 22, { display: true, color: T.sun, align: "center" });
    return;
  }
  const gap = diagram.layout === "steps" ? 0.55 : 0.35, w = (width - gap * (n - 1)) / n;
  const d = Math.min(1.1, w * 0.5), fitsColumns = diagramColumnsFit(diagram, top, width);
  const mark = (index: number) => diagram.layout === "steps" ? String(index + 1) : "★";
  if (!fitsColumns) {
    const rowGap = 0.14, rowHeight = (height - rowGap * (n - 1)) / n;
    items.forEach((item, index) => {
      const y = top + index * (rowHeight + rowGap), size = Math.min(0.66, rowHeight - 0.12);
      card(left, y, width, rowHeight);
      badge(left + 0.2, y + (rowHeight - size) / 2, mark(index), index, size);
      fit(item.title, left + 0.45 + size, y + 0.06, 3.6, rowHeight - 0.12, "cardTitle", { display: true });
      fit(item.note, left + 4.5 + size, y + 0.06, width - 4.75 - size, rowHeight - 0.12, "cardNote", { bold: true, color: "6B6862" });
    });
    return;
  }
  items.forEach((item, i) => {
    const x = left + i * (w + gap);
    card(x, top + d / 2, w, height - d / 2);
    badge(x + (w - d) / 2, top, mark(i), i, d);
    fit(item.title, x + 0.2, top + d + 0.2, w - 0.4, 0.85, "cardTitle", { display: true, valign: "top", align: "center" });
    fit(item.note, x + 0.2, top + d + 1.1, w - 0.4, height - d - 1.25, "cardNote", { bold: true, color: "6B6862", valign: "top", align: "center" });
    if (diagram.layout === "steps" && i < n - 1) {
      page.addShape(deck.ShapeType.chevron, { x: x + w + gap / 2 - 0.18, y: top + height / 2, w: 0.36, h: 0.5, fill: { color: T.night }, line: { transparency: 100 } });
    }
  });
}

/** D-267: one card per option, the letter in a round badge. On the answer slide the right card is green and
 * says so in words (never colour alone), the others step back. */
const RIGHT = "1E9E6A";
function drawQuiz(deck: pptxgen, page: Page, quiz: SlideQuiz, top: number, fit: SlideText, left: number, width: number, english: boolean) {
  const n = quiz.options.length, gap = 0.18, h = Math.min(1.05, (H - 0.7 - top - gap * (n - 1)) / n), letters = quizLetters(english);
  quiz.options.forEach((option, i) => {
    const y = top + i * (h + gap), right = quiz.reveal && i === quiz.correct - 1, faded = quiz.reveal && !right, d = Math.min(0.74, h - 0.16);
    page.addShape(deck.ShapeType.roundRect, { x: left, y, w: width, h, rectRadius: 0.2, fill: { color: right ? "DDF5E9" : T.white, transparency: faded ? 35 : 0 }, line: right ? { color: RIGHT, width: 3 } : { color: "E6DFD3", width: 1 } });
    const color = right ? RIGHT : faded ? "B9B3A8" : T.accents[i % T.accents.length]!;
    page.addShape(deck.ShapeType.ellipse, { x: left + 0.2, y: y + (h - d) / 2, w: d, h: d, fill: { color }, line: { transparency: 100 } });
    fit(letters[i]!, left + 0.2, y + (h - d) / 2, d, d, Math.round(d * 34), { display: true, color: faded ? T.white : textOn(color), align: "center" });
    const tagW = right ? 1.75 : 0;
    fit(option, left + 0.4 + d, y + 0.05, width - 0.65 - d - tagW, h - 0.1, "cardTitle", { bold: true, color: faded ? "6B6862" : T.ink });
    if (right) {
      page.addShape(deck.ShapeType.roundRect, { x: left + width - tagW - 0.1, y: y + (h - 0.44) / 2, w: tagW - 0.1, h: 0.44, rectRadius: 0.22, fill: { color: RIGHT }, line: { transparency: 100 } });
      fit(english ? "Correct" : "Правильно", left + width - tagW - 0.1, y + (h - 0.44) / 2, tagW - 0.1, 0.44, 16, { bold: true, color: T.white, align: "center" });
    }
  });
}

type DiagramItems = SlideDiagram["items"];
const LINE = "6B6862";
/** D-265: a bar chart with exact heights; the values stand on the bars, so nothing is read off by eye. */
function drawBars(deck: pptxgen, page: Page, items: DiagramItems, top: number, height: number, fit: SlideText, left: number, width: number) {
  const values = items.map(item => diagramNumber(item.note) ?? 0);
  const low = Math.min(0, ...values), high = Math.max(0, ...values), span = high - low || 1;
  const x0 = left + 0.3, w = width - 0.6, step = w / items.length, barW = Math.min(1.3, step * 0.62);
  const from = top + 0.65, plot = height - 1.4 - (low < 0 ? 0.4 : 0), y = (value: number) => from + ((high - value) / span) * plot;
  items.forEach((item, i) => {
    const value = values[i]!, cx = x0 + step * (i + 0.5), a = Math.min(y(value), y(0)), h = Math.max(0.02, Math.abs(y(value) - y(0)));
    page.addShape(deck.ShapeType.rect, { x: cx - barW / 2, y: a, w: barW, h, fill: { color: value < 0 ? "3BA9FF" : "2EC4B6" }, line: { transparency: 100 } });
    fit(item.note, cx - step / 2 + 0.03, value < 0 ? a + h + 0.02 : a - 0.42, step - 0.06, 0.4, "label", { bold: true, align: "center" });
    fit(item.title, cx - step / 2 + 0.03, top + height - 0.7, step - 0.06, 0.6, "label", { bold: true, color: LINE, align: "center", valign: "top" });
  });
  page.addShape(deck.ShapeType.line, { x: x0, y: y(0), w, h: 0, line: { color: LINE, width: 2 } });
}
/** D-265: points at their true places on a line (years, temperatures, numbers). Crowded labels take another row. */
function drawScale(deck: pptxgen, page: Page, items: DiagramItems, top: number, height: number, fit: SlideText, left: number, width: number) {
  const points = items.map(item => ({ ...item, value: diagramNumber(item.note) ?? 0 })).sort((a, b) => a.value - b.value);
  const low = points[0]!.value, span = points.at(-1)!.value - low || 1;
  const boxW = Math.min(2.4, (width - 0.6) / 3), x0 = left + 0.3 + boxW / 2, w = width - 0.6 - boxW, mid = top + height / 2, rowH = (height / 2 - 0.3) / 2;
  page.addShape(deck.ShapeType.line, { x: left + 0.3, y: mid, w: width - 0.6, h: 0, line: { color: LINE, width: 3, endArrowType: "triangle" } });
  const ends = [-9, -9, -9, -9];
  points.forEach((point, i) => {
    const x = x0 + ((point.value - low) / span) * w;
    // Rows 0 and 1 stand next to the line above and below it, 2 and 3 farther away.
    const free = ends.findIndex(end => x - boxW / 2 >= end - 0.001), row = free < 0 ? ends.indexOf(Math.min(...ends)) : free;
    ends[row] = x + boxW / 2;
    const above = row % 2 === 0, far = row >= 2, y = above ? mid - 0.2 - rowH * (far ? 2 : 1) : mid + 0.2 + rowH * (far ? 1 : 0);
    if (far) page.addShape(deck.ShapeType.line, { x, y: above ? y + rowH : mid, w: 0, h: above ? mid - y - rowH : y - mid, line: { color: "D9D2C7", width: 1.5 } });
    const color = T.accents[i % T.accents.length]!;
    page.addShape(deck.ShapeType.ellipse, { x: x - 0.14, y: mid - 0.14, w: 0.28, h: 0.28, fill: { color }, line: { color: T.white, width: 2 } });
    fit(point.note, x - boxW / 2 + 0.05, above ? y + rowH - 0.42 : y, boxW - 0.1, 0.4, "label", { bold: true, align: "center" });
    fit(point.title, x - boxW / 2 + 0.05, above ? y : y + 0.4, boxW - 0.1, rowH - 0.44, "label", { color: LINE, align: "center", valign: above ? "bottom" : "top" });
  });
}

type Picture = { bytes: Buffer; credit: string };
/** The source under a picture: small, but readable. */
const CREDIT_PT = 10;
const QUERY_FILLER = new Set(["the", "and", "with", "from", "for", "of", "in", "on", "at", "by", "a", "an", "to", "photo", "image", "picture", "view", "close", "up"]);
const DOCUMENT_FILE = /\.(pdf|djvu|tiff?|svg)$|\b(report|page|scan|scanned|document|letter|logo|poster|leaflet|brochure|newspaper|magazine|book|cover|stamp|map)\b/i;
/** D-172: a Commons file is kept only if its name carries the search's own words and it is not a
 * scanned page or a logo. Commons full-text search also matches file descriptions, so a vague
 * query returned unrelated files. Without this check a slide got a random picture. */
export function relevantCommonsFile(query: string, title: string) {
  const name = title.toLowerCase().replace(/[_-]+/g, " ");
  const queryText = query.toLowerCase();
  if (DOCUMENT_FILE.test(name) && !DOCUMENT_FILE.test(queryText)) return false;
  const words = queryText.split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3 && !QUERY_FILLER.has(w));
  if (!words.length) return false;
  const found = words.filter(w => name.includes(w.length > 5 ? w.slice(0, -2) : w)).length;
  return found >= (words.length >= 4 ? 2 : 1);
}

/** Commons writes service notes into the author field («No machine-readable author provided. X assumed…»): the viewer sees only the name. */
export function cleanCredit(text: string) {
  return text.replace(/No machine[- ]readable (?:author|source) provided\.?\s*/giu, "").replace(/\s*\(?\bbased on copyright claims\b\)?\.?/giu, "")
    .replace(/\s+assumed\b\.?/giu, "").replace(/\s+/gu, " ").replace(/^[\s.·]+|[\s·]+$/gu, "").trim();
}

const FREE_LICENCE = /^(public domain|no restrictions|cc0(?: [\d.]+)?|cc by(?:-sa)? [\d.]+(?: [a-z]{2,4})?)$/i;
/** Photos looked at together before one is chosen, and how many such groups: when none of the first
 * four fits (a plan, a copy, a detail), the next four are looked at. */
const PHOTO_CHOICES = 4, PHOTO_GROUPS = 2;
/** No new file is opened after this time: three slides share one background step of 300 s, and an AI picture may still follow. */
const PHOTO_SEARCH_MS = 45_000;
/**
 * A real photo of the named object. D-265: the first file with a similar name was often another thing
 * (a part of it, a model, a map). The picture of the object's own Wikipedia article comes first, then the
 * Commons search, and `choose` looks at four at a time and takes the one that fits the slide, or none.
 */
export async function slidePicture(query: string, choose?: (pictures: { title: string; bytes: Buffer }[]) => Promise<number>): Promise<Picture | undefined> {
  if (!query.trim()) return;
  try {
    const lead = choose ? await articlePicture(query).catch(() => undefined) : undefined;
    type Found = Awaited<ReturnType<typeof commonsPictures>>[number];
    const seen = new Set<string>();
    let chosen: { image: Found; bytes: Buffer } | undefined, opened = 0;
    const look = async (files: Found[]) => {
      // Counted from here: a slow list of files must not leave a found photo unopened.
      const until = Date.now() + PHOTO_SEARCH_MS;
      const rest = files.filter(p => FREE_LICENCE.test(p.license) && !seen.has(p.title));
      for (let group = 0; group < (choose ? PHOTO_GROUPS : 1) && rest.length && !chosen && Date.now() < until; group++) {
        const ready: { image: Found; bytes: Buffer }[] = [];
        // One at a time: Wikimedia refuses bursts. A file that does not open gives way to the next one.
        while (rest.length && ready.length < (choose ? PHOTO_CHOICES : 1) && Date.now() < until) {
          const image = rest.shift()!;
          if (seen.has(image.title)) continue;
          seen.add(image.title);
          try { ready.push({ image, bytes: await normaliseIllustration(await downloadCommonsPicture(image.url)) }); } catch { continue; }
        }
        opened += ready.length;
        if (ready.length) chosen = ready[choose ? await choose(ready.map(r => ({ title: r.image.title, bytes: r.bytes }))) : 0];
      }
    };
    // The object's own article and category first: they need no search, which is often «too busy».
    if (choose) await look([...(lead ? [lead] : []), ...(await objectPictures(query)).filter(p => relevantCommonsFile(query, p.title))]);
    let searched = -1;
    if (!chosen) {
      const matches = await commonsPictures(query).catch(error => { console.warn(`deck photo search: ${(error as Error).message}`); return []; });
      searched = matches.length;
      await look(matches.filter(p => relevantCommonsFile(query, p.title)));
    }
    if (!chosen) { console.warn(`deck photo not found: ${query.slice(0, 80)} (article ${lead ? "yes" : "no"}, search ${searched}, opened ${opened})`); return; }
    const { image, bytes } = chosen;
    return { bytes, credit: [cleanCredit(image.title.replace(/\.(?:jpe?g|png|webp|tiff?|gif)$/iu, "")), cleanCredit(image.credit), image.license, image.sourceUrl].filter(Boolean).join(" · ") };
  } catch (error) { console.warn(`deck photo search failed: ${query.slice(0, 80)}: ${(error as Error).message}`); return; } // The slide then keeps a text-only layout.
}

/** Picture layouts, used in turn so neighbouring slides never look the same (D-153). */
export type PictureLayout = "full" | "side" | "half" | "poster" | "quiz" | "map";
const ROTATION: PictureLayout[] = ["full", "half", "poster", "side", "half"];
/** The exact [heading w, h, takeaway w, h] boxes of each layout (see buildLessonPptx). */
const ROOM: Record<PictureLayout, [number, number, number, number]> = {
  full: [11.6, 1.5, 11.6, 1.2], side: [6.0, 2.2, 6.0, 2.6], half: [5.33, 2.4, 5.33, 3.2], poster: [4.53, 2.2, 4.83, 2.9], quiz: [6.33, 1.85, 6.73, 2.9], map: [4.43, 2.3, 4.43, 3.2],
};

/** Chooses the layout of a picture slide: maps keep the whole picture, questions get the quiz
 * look, the rest take turns. Long text moves to a layout with more room. */
export function pictureLayout(slide: Slide, turn: number, previous?: PictureLayout): PictureLayout {
  // D-203: the author's screenshot is shown whole, like a map, so no part of it is cut off.
  if (slide.visual?.kind === "map" || slide.visual?.kind === "screen") return "map";
  if (isQuestion(slide) && previous !== "quiz") return "quiz";
  let layout = ROTATION[turn % ROTATION.length]!;
  if (layout === previous) layout = ROTATION[(turn + 1) % ROTATION.length]!;
  // A full-screen picture carries only a short thought; longer text needs a panel of its own.
  if ((layout === "full" || layout === "side") && (slide.takeaway.length > 130 || slide.heading.length > 55)) layout = "half";
  // D-155: the text must fit at the deck's full scale; otherwise a roomier layout, not a smaller font.
  const room = (l: PictureLayout) => { const [hw, hh, tw, th] = ROOM[l]; return fitsAt(slide.heading, hw, hh, TYPE_SCALE.heading, true) && fitsAt(slide.takeaway, tw, th, TYPE_SCALE.body); };
  if (!room(layout)) layout = (["half", "side", "quiz", "poster"] as PictureLayout[]).find(l => l !== previous && (l !== "quiz" || isQuestion(slide)) && room(l)) ?? "half";
  return layout;
}

/** Lays out a generated deck. `pictures[i]` holds the stored picture of slide i (ADR-050);
 * a slide without one gets a bold colour layout instead of decorative pictures. D-155: the deck is
 * laid out twice; the first pass only measures what size each text role needs, the second draws
 * every slide with the deck's one type scale. */
/** D-203: `course` — a course module (adult: no Вогник, the adult channel; English: English labels). */
export interface DeckLayoutOptions { subject?: string; course?: DeckVoiceOptions & { module?: boolean } }
export async function buildLessonPptx(title: string, plan: LessonSlidePlan, pictures: (Buffer | undefined)[] = [], options: DeckLayoutOptions = {}) {
  const need: Partial<Sizes> = {};
  await layoutDeck(title, plan, pictures, options, { sizes: { ...TYPE_SCALE }, need });
  const deck = await layoutDeck(title, plan, pictures, options, { sizes: deckSizes(need) });
  return Buffer.from(await deck.write({ outputType: "nodebuffer" }) as Buffer);
}

/** D-165: labels of a maths drawing, centred on their points, in bold slide text on a white chip so
 * lines under them stay readable; kept inside the drawing. */
function sketchLabels(deck: pptxgen, page: Page, fit: SlideText, labels: SketchLabel[], ix: number, iy: number, w: number, h: number, pass: Pass) {
  // A drawing across the whole slide has room for bigger words.
  const base = Math.max(14, Math.round(pass.sizes.label * 1.25)), size = Math.round(Math.min(28, Math.max(base, base * w / 7.7)));
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  for (const label of labels) {
    if (label.tick) {
      // A number under an axis stands exactly at its mark: small, without a chip, never moved.
      const ts = Math.max(12, Math.min(18, Math.round(w * 2.6))), tw = 0.1 + measuredWidth(label.name, ts) / 72 / 0.93;
      fit(label.name, ix + label.x * w - tw / 2, iy + label.y * h - 0.17, tw, 0.34, ts, { bold: true, align: "center" });
      continue;
    }
    const lw = Math.min(w - 0.1, 0.22 + measuredWidth(label.name, size) / 72 / 0.93), lh = 0.42 * size / base;
    const lx = Math.min(Math.max(ix + label.x * w - (label.left ? 0 : lw / 2), ix), ix + w - lw);
    let ly = Math.min(Math.max(iy + label.y * h - lh / 2, iy), iy + h - lh);
    // Two labels never cover each other: the later one moves just below (or above) the earlier.
    const hits = (y: number) => placed.some(b => lx < b.x + b.w && b.x < lx + lw && y < b.y + b.h && b.y < y + lh);
    for (const step of [lh, -lh, 2 * lh, -2 * lh]) { if (!hits(ly)) break; const next = ly + step; if (next >= iy && next + lh <= iy + h && !hits(next)) { ly = next; break; } }
    placed.push({ x: lx, y: ly, w: lw, h: lh });
    page.addShape(deck.ShapeType.roundRect, { x: lx, y: ly, w: lw, h: lh, rectRadius: 0.1, fill: { color: T.white, transparency: 15 }, line: { transparency: 100 } });
    fit(label.name, lx, ly, lw, lh, size, { bold: true, align: "center" });
  }
}

/** ADR-051: map labels are slide text next to each marker, never letters inside the picture. Each takes the
 * free side of its marker: names used to cover the way and one another on a crowded map (D-265). */
const WATER = "1F6E9C";
function mapLabels(deck: pptxgen, page: Page, fit: SlideText, slide: LessonSlidePlan["slides"][number], ix: number, iy: number, w: number, h: number, accent: string, pass: Pass) {
  // A place outside the drawn map has no marker on it: its label is left out, not drawn off the slide.
  const labels = (slide.visual?.labels ?? []).filter(l => l.x >= -0.02 && l.x <= 1.02 && l.y >= -0.02 && l.y <= 1.02);
  const at = (l: { x: number; y: number }) => ({ x: ix + l.x * w, y: iy + l.y * h });
  const markers = labels.filter(l => !l.area && !l.water).map(at);
  const way = slide.map?.route ? markers.slice(1).flatMap((to, i) => Array.from({ length: 21 }, (_, n) => ({ x: markers[i]!.x + (to.x - markers[i]!.x) * n / 20, y: markers[i]!.y + (to.y - markers[i]!.y) * n / 20 }))) : [];
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const inside = (b: { x: number; y: number; w: number; h: number }, p: { x: number; y: number }, gap: number) => p.x > b.x - gap && p.x < b.x + b.w + gap && p.y > b.y - gap && p.y < b.y + b.h + gap;
  for (const label of labels) {
    // The chip is as wide as its words at the deck's label size, so every label has one size.
    const lw = Math.min(w - 0.2, 0.3 + measuredWidth(label.name, pass.sizes.label) / 72 / 0.93), lh = 0.38, { x, y } = at(label);
    const near = [0.16, 0.45, 0.8].flatMap(d => [[d, -lh / 2], [-d - lw, -lh / 2], [-lw / 2, -d - lh], [-lw / 2, d], [d * 0.7, -d * 0.7 - lh], [d * 0.7, d * 0.7], [-d * 0.7 - lw, -d * 0.7 - lh], [-d * 0.7 - lw, d * 0.7]].map(([dx, dy]) => ({ dx: dx!, dy: dy!, far: d })));
    const over = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35].flatMap(dy => [0, 0.7, -0.7, 1.4, -1.4].map(dx => ({ dx: dx - lw / 2, dy: dy - lh / 2, far: Math.hypot(dx, dy) })));
    let best = { x: 0, y: 0, w: lw, h: lh }, least = Infinity;
    for (const spot of label.area || label.water ? over : near) {
      const box = { x: Math.min(Math.max(x + spot.dx, ix), ix + w - lw), y: Math.min(Math.max(y + spot.dy, iy), iy + h - lh), w: lw, h: lh };
      const cost = placed.filter(b => box.x < b.x + b.w && b.x < box.x + lw && box.y < b.y + b.h && b.y < box.y + lh).length * 100
        + markers.filter(m => inside(box, m, 0.06)).length * 40 + way.filter(p => inside(box, p, 0.03)).length * 3 + spot.far * 4;
      if (cost < least) { least = cost; best = box; }
    }
    placed.push(best);
    page.addShape(deck.ShapeType.roundRect, { ...best, rectRadius: 0.19, fill: { color: label.area ? T.night : label.water ? WATER : T.white, transparency: label.area || label.water ? 15 : 5 }, line: { color: label.area ? T.night : label.water ? WATER : accent, width: 1.5 } });
    fit(label.name, best.x, best.y, lw, lh, "label", { bold: true, align: "center", ...(label.area || label.water ? { color: T.white } : {}) });
  }
}

const BLANK = "image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
async function layoutDeck(title: string, plan: LessonSlidePlan, pictures: (Buffer | undefined)[], options: DeckLayoutOptions, pass: Pass) {
  // D-203: adult course modules have a grown-up look: the children's mascot Вогник stays out.
  const grownUp = options.course?.audience === "adult", english = options.course?.language === "en";
  const mascot = (page: Page, mood: MascotMood, x: number, y: number, size: number) => grownUp ? Promise.resolve() : drawMascot(page, mood, x, y, size);
  // Measuring needs no pictures: skip the (slow) image work in the first pass.
  const picture = async (make: () => Promise<Buffer>) => pass.need ? BLANK : data(await make());
  const deck = new pptxgen();
  deck.layout = "LAYOUT_WIDE";
  deck.title = title;
  deck.author = "AI-TUTOR";
  const total = plan.slides.length, accent = subjectColor(options.subject ?? title);
  const panels = [accent, T.night, "5B4BD6", "1E7F78"];
  let turn = 0, previous: PictureLayout | undefined, plainTurn = 0;
  const firstPicture = pictures.find((p, i) => p && plan.slides[i]?.visual?.kind !== "map" && plan.slides[i]?.visual?.kind !== "screen");
  for (const [i, s] of plan.slides.entries()) {
    const page = deck.addSlide();
    page.background = { color: T.cream };
    const fit = slideText(page, i + 1, pass);
    // D-165: a maths drawing made by code is the slide's picture; a textbook figure or a photo wins on a board.
    const sketch = s.sketch ? await (await import("./math/sketch")).renderSketch(s.sketch) : undefined;
    const bytes = pictures[i] ?? (s.board?.length ? undefined : sketch?.bytes);
    const sketchOnly = !!sketch && !pictures[i];
    const visual = s.visual;
    // D-176: the closing «Що далі?» slide is not the lesson's last slide (the conclusion is).
    const last = i === total - (plan.slides[total - 1]?.outro ? 2 : 1) && total > 2;
    const credit = visual?.kind === "photo" ? (english ? "Photo · " : "Фото · ") + (visual.credit ?? "") : visual?.credit ?? "";
    const creditLine = (dark: boolean, x = 0.45, w = 9.5, strip = dark) => {
      // «Unknown authorUnknown author» comes from Wikimedia's own hidden copy of the name.
      let line = credit.replace(/\s·\shttps?:\/\/\S+$/u, "").replace(/(^|· )([^·]{4,}?)\2(?= ·|$)/gu, "$1$2").trim();
      const wide = () => measuredWidth(line, CREDIT_PT) / 72 / 0.93 + 0.12;
      // One line at one size, clear of the slide number. What is too long loses words from its longest part, so the
      // author and the licence stay; the full credit is in the notes.
      const room = Math.min(w, W - 1.6 - x) - 0.16;
      if (wide() > room) line = line.replace(/\s*\([^()]*\)$/u, "");
      while (line.length > 12 && wide() > room) {
        const parts = line.split(" · "), longest = parts.reduce((best, part, i) => part.length > parts[best]!.length ? i : best, 0);
        parts[longest] = parts[longest]!.replace(/…$/u, "").slice(0, -2).trimEnd() + "…";
        line = parts.join(" · ");
      }
      if (!bytes || !line || wide() > room) return;
      // On a photo the source stands on its own dark strip: plain small letters melted into the picture. No link
      // on the words (it turned them blue); the address is in the notes.
      if (strip) page.addShape(deck.ShapeType.roundRect, { x, y: H - 0.42, w: wide() + 0.16, h: 0.3, rectRadius: 0.08, fill: { color: T.night, transparency: 25 }, line: { transparency: 100 } });
      fit(line, x + (strip ? 0.08 : 0), H - 0.4, wide(), 0.26, CREDIT_PT, { color: dark ? T.white : "4A4742" });
    };
    const notes = () => page.addNotes([s.narration, ...(visual?.kind === "photo" && bytes ? [[visual.credit, visual.sourceUrl].filter(Boolean).join(" · ")] : [])].join("\n\n"));

    if (s.cover) {
      // Cover: the lesson's first picture across the screen, the title large, Вогник says hello.
      if (firstPicture) page.addImage({ data: await picture(() => cover(firstPicture, W, H, "left")), x: 0, y: 0, w: W, h: H });
      else { page.background = { color: T.night }; blob(deck, page, 9.4, -1.2, 5, accent, 55); blob(deck, page, -1.4, 5.0, 3.6, T.lilac, 55); }
      band(deck, page, accent);
      const chip = options.course?.module ? (english ? "Course module" : "Модуль курсу") : options.subject ? `${options.subject.slice(0, 30)}` : "Урок";
      const cw = Math.min(5.5, 0.6 + chip.length * 0.16);
      page.addShape(deck.ShapeType.roundRect, { x: 0.8, y: 0.85, w: cw, h: 0.56, rectRadius: 0.28, fill: { color: accent }, line: { transparency: 100 } });
      fit(chip, 0.8, 0.85, cw, 0.56, 18, { bold: true, color: textOn(accent), align: "center" });
      // D-176: «ти дізнаєшся» — up to three short promises under the title (the voice says them too).
      const promise = (s.promise ?? []).slice(0, 3);
      fit(s.heading, 0.8, 1.75, 8.6, promise.length ? 1.95 : 3.4, "title", { display: true, color: T.white, valign: "top" });
      promise.forEach((item, n) => {
        const y = 3.85 + n * 0.5;
        page.addShape(deck.ShapeType.ellipse, { x: 0.85, y: y + 0.13, w: 0.2, h: 0.2, fill: { color: accent }, line: { transparency: 100 } });
        fit(item.charAt(0).toUpperCase() + item.slice(1), 1.2, y, 8.2, 0.46, 22, { bold: true, color: T.white });
      });
      if (promise.length || grownUp) {
        await mascot(page, "wow", W - 2.6, H - 2.55, 2.1);
      } else {
        await mascot(page, "wow", 0.6, 4.85, 2.3);
        page.addShape(deck.ShapeType.wedgeRoundRectCallout, { x: 3.05, y: 5.45, w: 3.9, h: 0.95, fill: { color: T.white }, line: { transparency: 100 } });
        fit("Вирушаймо!", 3.25, 5.5, 3.5, 0.85, 26, { bold: true, align: "center" });
      }
      page.addNotes(s.narration);
      continue;
    }

    if (s.outro) {
      // D-176: «Що далі?» — the invitation to the subject's playlist, on the lesson's first picture.
      if (firstPicture) page.addImage({ data: await picture(() => cover(firstPicture, W, H, "left")), x: 0, y: 0, w: W, h: H });
      else { page.background = { color: T.night }; blob(deck, page, 9.4, -1.2, 5, accent, 55); }
      band(deck, page, accent);
      fit(s.heading, 0.8, 1.0, 8.6, 1.3, "title", { display: true, color: T.white, valign: "top" });
      fit(s.takeaway, 0.8, 2.55, 8.0, 1.5, 30, { bold: true, color: T.white, valign: "top" });
      page.addShape(deck.ShapeType.roundRect, { x: 0.8, y: 4.35, w: 5.6, h: 0.7, rectRadius: 0.35, fill: { color: accent }, line: { transparency: 100 } });
      fit(`▶ ${channelHandle(options.course)}`, 0.8, 4.35, 5.6, 0.7, 22, { bold: true, color: textOn(accent), align: "center" });
      if (!grownUp) {
        await mascot(page, "wink", W - 3.0, H - 3.0, 2.5);
        page.addShape(deck.ShapeType.wedgeRoundRectCallout, { x: W - 5.6, y: H - 2.6, w: 2.7, h: 0.85, fill: { color: T.white }, line: { transparency: 100 } });
        fit("До зустрічі!", W - 5.5, H - 2.55, 2.5, 0.75, 24, { bold: true, align: "center" });
      }
      page.addNotes(s.narration);
      continue;
    }

    if (s.quiz && s.quiz.options.length >= 2) {
      // D-267: answer options drawn by code: the letters are always there and the right one is marked by number.
      // The picture is shown whole, never cropped: the question is often about a detail at its edge.
      const art = bytes ?? sketch?.bytes, left = art ? 6.2 : 0.6, width = W - left - 0.6;
      if (art) {
        const box = await contain(art, 5.1, 5.2, !!pass.need), fy = 1.25 + (5.2 - box.h) / 2, fx = 0.55 + (5.1 - box.w) / 2;
        page.addShape(deck.ShapeType.roundRect, { x: fx - 0.12, y: fy - 0.12, w: box.w + 0.24, h: box.h + 0.24, rectRadius: 0.15, fill: { color: T.white }, line: { transparency: 100 } });
        page.addImage({ data: pass.need ? BLANK : data(box.bytes), x: fx, y: fy, w: box.w, h: box.h, altText: s.caption });
        if (sketchOnly) sketchLabels(deck, page, fit, sketch!.labels, fx, fy, box.w, box.h, pass);
        else if (visual?.kind === "map") mapLabels(deck, page, fit, s, fx, fy, box.w, box.h, accent, pass);
      }
      band(deck, page, accent);
      blob(deck, page, W - 2.0, -1.3, 3.2, accent, 82);
      pill(deck, page, left, 0.5, 1.0, accent);
      fit(s.heading, left, 0.65, width - 0.8, 1.15, "heading", { display: true });
      if (s.takeaway && !repeats(s)) fit(s.takeaway, left, 1.85, width, 0.75, "body", { bold: true, color: "6B6862", valign: "top" });
      drawQuiz(deck, page, s.quiz, 2.75, fit, left, width, english);
      creditLine(false, 0.45, 5.3);
      counter(deck, page, fit, i + 1, total, false);
      notes();
      continue;
    }

    if (s.board?.length) {
      // Loaded only for maths boards, so MathJax never touches other lessons' decks.
      const { BOARD_NOTE_PT, boardRows, boardScale, notebookSheet, rowWidth, wrapLongNotes } = await import("./math/board");
      // D-159: maths — a notebook page with the solution written line by line; a textbook figure
      // (when the problem has one) sits beside it on a white card.
      band(deck, page, accent);
      blob(deck, page, W - 2.2, -1.5, 3.4, accent, 84);
      const art = bytes ?? sketch?.bytes;
      // A number line or a bar is wide and low: it stands across the whole slide above a short board.
      const lines = await boardRows(s.board, plan.slides[i - 1]?.board ?? []);
      const sheetBox = (w: number, h: number) => [w - 1.3, h - 0.5] as const;
      const wideStrip = !bytes && sketch && sketch.ratio >= 1.9 ? await contain(sketch.bytes, W - 1.2, 2.75, !!pass.need) : undefined;
      // Whichever place leaves the formulas larger: beside the drawing they once shrank to tiny letters on an empty page.
      const sizeIn = async (w: number, h: number) => { const box = sheetBox(w, h); return boardScale(await wrapLongNotes(lines, ...box), ...box, 0); };
      const strip = wideStrip && await sizeIn(W - 1.2, H - 2.3 - wideStrip.h) >= Math.min(1, await sizeIn(W - 1.2 - 5.9, H - 2.05)) ? wideStrip : undefined;
      // The scheme the voice speaks about («+» is an action, «−» is a sign) stands under a short board.
      const scheme = !art && s.diagram && s.diagram.items.length >= 2 ? s.diagram : undefined;
      const figureW = art && !strip ? (bytes ? 4.3 : 5.6) : 0;
      pill(deck, page, 0.6, 0.38, 1.0, accent);
      fit(s.heading, 0.6, 0.5, W - 1.2 - (figureW ? 0 : 0.6), 0.85, "heading", { display: true });
      const sheetY = 1.5 + (strip ? strip.h + 0.25 : 0), sheetH = scheme ? 2.0 : H - sheetY - 0.55, sheetW = W - 1.2 - (figureW ? figureW + 0.3 : 0);
      page.addImage({ data: pass.need ? BLANK : data(await notebookSheet(sheetW, sheetH)), x: 0.6, y: sheetY, w: sheetW, h: sheetH, altText: "Сторінка зошита" });
      const helper = !art && !scheme && (last || isQuestion(s));
      const innerW = sheetW - 1.3 - (helper ? 1.9 : 0), innerH = sheetH - 0.5;
      const rows = await wrapLongNotes(lines, innerW, innerH), scale = boardScale(rows, innerW, innerH);
      let y = sheetY + 0.25;
      for (const row of rows) {
        const h = row.h * scale, x0 = 1.05;
        if (row.answer) page.addShape(deck.ShapeType.roundRect, { x: x0 - 0.15, y: y + 0.02, w: Math.min(innerW + 0.3, rowWidth(row, scale) + 0.3), h: h - 0.04, rectRadius: 0.12, fill: { color: T.sun, transparency: 55 }, line: { transparency: 100 } });
        if (row.isNew && !row.more && rows.some(r => !r.isNew)) page.addShape(deck.ShapeType.roundRect, { x: 0.72, y: y + h / 2 - 0.16, w: 0.12, h: 0.32, rectRadius: 0.06, fill: { color: T.coral }, line: { transparency: 100 } });
        let x = x0;
        if (row.note) {
          const nw = Math.min(innerW, row.noteW * scale);
          fit(row.note, x, y, nw + 0.05, h, Math.round(BOARD_NOTE_PT * scale), { bold: row.answer || !row.tex, color: row.isNew ? T.ink : "5E5A55" });
          x += nw + 0.15 * scale;
        }
        if (row.tex) {
          const w = row.tex.w * scale, th = row.tex.h * scale;
          page.addImage({ data: pass.need ? BLANK : png(row.tex.png), x, y: y + (h - th) / 2, w, h: th, altText: s.board[rows.filter(r => !r.more).indexOf(row)]?.tex ?? "" });
          x += w + 0.1 * scale;
        }
        if (row.after) fit(row.after, x, y, Math.min(row.afterW * scale + 0.05, 0.6 + innerW + 1.05 - x), h, Math.round(BOARD_NOTE_PT * scale), { color: row.isNew ? T.ink : "5E5A55" });
        y += h;
      }
      if (scheme) drawDiagram(deck, page, scheme, 3.75, fit);
      if (strip) {
        const fx = (W - strip.w) / 2, fy = 1.42;
        page.addShape(deck.ShapeType.roundRect, { x: 0.6, y: fy, w: W - 1.2, h: strip.h, rectRadius: 0.2, fill: { color: T.white }, line: { transparency: 100 } });
        page.addImage({ data: pass.need ? BLANK : data(strip.bytes), x: fx, y: fy, w: strip.w, h: strip.h, altText: s.caption });
        sketchLabels(deck, page, fit, sketch!.labels, fx, fy, strip.w, strip.h, pass);
      } else if (art) {
        const box = await contain(art, figureW - 0.3, sheetH - 0.3, !!pass.need);
        const fx = W - 0.6 - figureW + (figureW - box.w) / 2, fy = sheetY + (sheetH - box.h) / 2;
        page.addShape(deck.ShapeType.roundRect, { x: fx - 0.15, y: fy - 0.15, w: box.w + 0.3, h: box.h + 0.3, rectRadius: 0.2, fill: { color: T.white }, line: { transparency: 100 },
          shadow: { type: "outer", blur: 8, offset: 2, angle: 90, color: "000000", opacity: 0.12 } });
        page.addImage({ data: pass.need ? BLANK : data(box.bytes), x: fx, y: fy, w: box.w, h: box.h, altText: s.caption });
        if (!bytes && sketch) sketchLabels(deck, page, fit, sketch.labels, fx, fy, box.w, box.h, pass);
        if (s.caption && bytes) fit(s.caption, W - 0.6 - figureW, H - 0.5, figureW - 0.9, 0.3, 11, { color: "6B6862", align: "center" });
      } else if (helper) await mascot(page, last ? "joy" : "think", W - 2.45, H - 2.55, 1.9);
      counter(deck, page, fit, i + 1, total, false);
      notes();
      continue;
    }

    if (s.example && s.example.kind !== "none" && s.example.source.trim()) {
      // D-195 (Alex 2026-12-15): the real example itself — code in an editor with the page it makes
      // in a browser beside it, or a sentence written large with its key parts marked.
      band(deck, page, accent);
      blob(deck, page, W - 2.0, -1.3, 3.2, accent, 84);
      pill(deck, page, 0.6, 0.38, 1.0, accent);
      fit(s.heading, 0.6, 0.5, W - 1.2, 0.85, "heading", { display: true });
      if (s.takeaway) fit(s.takeaway, 0.6, 1.38, W - 1.2, 0.5, 18, { bold: true, color: "6B6862" });
      // D-233 (2026-12-19): a slide that has both the author's screenshot and the request shows both,
      // the screenshot on the left and the request card beside it.
      if (s.visual?.kind === "screen" && bytes) {
        const box = await contain(bytes, (W - 1.2) * 0.58, H - 2.0 - 0.8);
        page.addImage({ data: data(box.bytes), x: 0.6, y: 2.0, w: box.w, h: box.h, altText: s.caption });
        fit(english ? "Screenshot: course author" : "Скріншот автора курсу", 0.6, Math.min(H - 0.55, 2.05 + box.h), box.w, 0.3, 11, { color: "6B6862" });
        drawExample(deck, page, fit, s.example, 0.6 + box.w + 0.3, 2.0, W - 1.2 - box.w - 0.3, H - 2.0 - 0.7, english);
      } else drawExample(deck, page, fit, s.example, 0.6, 2.0, W - 1.2, H - 2.0 - 0.7, english);
      counter(deck, page, fit, i + 1, total, false);
      notes();
      continue;
    }

    if (s.visualType === "diagram" && s.diagram && s.diagram.items.length >= 2) {
      // Diagram: the title on the cream page, fact cards with round badges; D-153 (Alex 2026-12-03,
      // "a picture on every slide"): the topic's picture fills a column on the left, edge to edge.
      // A narrower picture column when the cards need the room to keep their text at full size.
      const pw = !bytes ? 0 : diagramColumnsFit(s.diagram, 2.95, W - 5.2) ? 4.0 : diagramColumnsFit(s.diagram, 2.95, W - 3.8) ? 2.6 : 4.0;
      const left = pw + 0.6, width = W - left - 0.6;
      if (bytes) page.addImage({ data: await picture(() => cover(bytes, pw, H)), x: 0, y: 0, w: pw, h: H, altText: s.caption });
      band(deck, page, accent);
      blob(deck, page, W - 2.0, -1.3, 3.2, accent, 82);
      pill(deck, page, left, 0.5, 1.0, accent);
      fit(s.heading, left, 0.65, width - 0.8, 1.2, "heading", { display: true });
      fit(s.takeaway, left, 1.9, width, 0.9, "body", { bold: true, color: "6B6862", valign: "top" });
      drawDiagram(deck, page, s.diagram, 2.95, fit, left, width);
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
      const mood: MascotMood | undefined = grownUp ? undefined : last ? "joy" : isQuestion(s) ? "think" : undefined;
      if (mood) await mascot(page, mood, W - 4.0, 2.2, 3.4);
      const tw = mood ? 8.2 : 11.6;
      pill(deck, page, 0.85, 1.0, 1.2, ink === T.white ? T.sun : T.night);
      fit(s.heading, 0.85, 1.3, tw, 2.3, "heading", { display: true, color: ink, valign: "bottom" });
      fit(s.takeaway, 0.85, 3.85, tw, 2.9, "body", { bold: true, color: ink, valign: "top" });
      counter(deck, page, fit, i + 1, total, ink === T.white);
      notes();
      continue;
    }

    const layout = sketchOnly ? "map" as const : pictureLayout(s, turn++, previous);
    previous = layout;
    const panel = panels[turn % panels.length]!, ink = textOn(panel);

    if (layout === "full" || layout === "side") {
      // The picture fills the whole screen; a soft dark gradient carries the white words.
      const full = layout === "full";
      page.addImage({ data: await picture(() => cover(bytes, W, H, full ? "bottom" : "left")), x: 0, y: 0, w: W, h: H, altText: s.caption });
      band(deck, page, accent);
      if (full) {
        pill(deck, page, 0.8, 4.0, 1.1, accent);
        fit(s.heading, 0.8, 4.2, 11.6, 1.5, "heading", { display: true, color: T.white, valign: "bottom" });
        fit(s.takeaway, 0.8, 5.8, 11.6, 1.2, "body", { bold: true, color: T.white, valign: "top" });
      } else {
        pill(deck, page, 0.8, 1.2, 1.1, accent);
        fit(s.heading, 0.8, 1.45, 6.0, 2.2, "heading", { display: true, color: T.white, valign: "bottom" });
        fit(s.takeaway, 0.8, 3.9, 6.0, 2.6, "body", { bold: true, color: T.white, valign: "top" });
      }
      if (last) await mascot(page, "joy", W - 2.9, H - 3.2, 2.5);
      creditLine(true);
      counter(deck, page, fit, i + 1, total, true);
    } else if (layout === "half") {
      // The picture fills more than half, edge to edge; the rest is a coloured panel.
      const pictureLeft = turn % 2 === 0, pw = 7.0, px = pictureLeft ? 0 : W - pw, tx = pictureLeft ? pw + 0.45 : 0.55, tw = W - pw - 1.0;
      page.background = { color: panel };
      page.addImage({ data: await picture(() => cover(bytes, pw, H)), x: px, y: 0, w: pw, h: H, altText: s.caption });
      band(deck, page, accent);
      blob(deck, page, pictureLeft ? W - 2.2 : pw - 3.0, -1.4, 3.2, T.white, 86);
      pill(deck, page, tx, 1.0, 1.0, ink === T.white ? T.sun : T.night);
      fit(s.heading, tx, 1.25, tw, 2.4, "heading", { display: true, color: ink, valign: "bottom" });
      fit(s.takeaway, tx, 3.85, tw, 3.2, "body", { bold: true, color: ink, valign: "top" });
      if (last) await mascot(page, "joy", pictureLeft ? W - 2.3 : pw - 2.3, H - 2.3, 1.9);
      creditLine(true, px + 0.3, pw - 0.6);
      counter(deck, page, fit, i + 1, total, ink === T.white);
    } else if (layout === "poster") {
      // Cream page, a big rounded picture and the title on a coloured sticker beside it.
      blob(deck, page, -1.7, -1.9, 5.4, accent, 80);
      blob(deck, page, W - 2.3, H - 2.5, 3.8, T.teal, 80);
      const iw = 7.1, ih = 6.5, ix = 0.45, iy = 0.5;
      page.addImage({ data: await picture(() => rounded(bytes, iw, ih, T.cream, 0.45)), x: ix, y: iy, w: iw, h: ih, altText: s.caption });
      band(deck, page, accent);
      const sx = ix + iw + 0.3, sw = W - sx - 0.45;
      page.addShape(deck.ShapeType.roundRect, { x: sx, y: 0.85, w: sw, h: 2.6, rectRadius: 0.3, fill: { color: panel }, line: { transparency: 100 }, rotate: -1.5,
        shadow: { type: "outer", blur: 8, offset: 3, angle: 90, color: "000000", opacity: 0.22 } });
      fit(s.heading, sx + 0.25, 1.05, sw - 0.5, 2.2, "heading", { display: true, color: ink });
      fit(s.takeaway, sx + 0.1, 3.75, sw - 0.2, 2.9, "body", { bold: true, valign: "top" });
      if (last) await mascot(page, "joy", W - 2.0, H - 2.1, 1.7);
      creditLine(false, ix, iw);
      counter(deck, page, fit, i + 1, total, false);
    } else if (layout === "quiz") {
      // A question: lilac page, a round picture, Вогник thinking and the question in a speech bubble.
      page.background = { color: "5B4BD6" };
      band(deck, page, accent);
      blob(deck, page, W - 2.6, H - 2.4, 3.6, T.white, 88);
      const d = 4.86;
      page.addImage({ data: await picture(() => rounded(bytes, d, d, "5B4BD6", "circle", T.sun)), x: 0.52, y: 1.67, w: d, h: d, altText: s.caption });
      await mascot(page, "think", 3.9, 0.35, 1.9);
      const bx = 5.9, bw = W - bx - 0.5;
      page.addShape(deck.ShapeType.wedgeRoundRectCallout, { x: bx, y: 0.8, w: bw, h: 2.3, fill: { color: T.white }, line: { transparency: 100 } });
      fit(s.heading, bx + 0.3, 0.95, bw - 0.6, 1.85, "heading", { display: true });
      fit(s.takeaway, bx + 0.1, 3.5, bw - 0.2, 2.9, "body", { bold: true, color: T.white, valign: "top" });
      creditLine(true);
      counter(deck, page, fit, i + 1, total, true);
    } else {
      // Map: the whole map (labels sit on known points), text on a coloured side panel.
      page.background = { color: panel };
      band(deck, page, accent);
      const wide = visual?.kind === "map" || (sketchOnly && sketch!.ratio >= 1.9) ? await contain(bytes, W - 0.9, sketchOnly ? 4.7 : 5.1, !!pass.need) : undefined;
      if (wide && wide.w > (sketchOnly ? 8.5 : 10)) {
        // A wide map (a journey, the world) takes the whole width; the words stand above and below it.
        const ix = (W - wide.w) / 2, iy = 1.35 + (sketchOnly ? Math.max(0, (4.7 - wide.h) / 2) : 0);
        fit(s.heading, 0.45, 0.4, W - 0.9, 0.8, "heading", { display: true, color: ink });
        page.addShape(deck.ShapeType.roundRect, { x: ix - 0.08, y: iy - 0.08, w: wide.w + 0.16, h: wide.h + 0.16, rectRadius: 0.15, fill: { color: T.white }, line: { transparency: 100 } });
        page.addImage({ data: pass.need ? BLANK : data(wide.bytes), x: ix, y: iy, w: wide.w, h: wide.h, altText: s.caption });
        if (sketchOnly) sketchLabels(deck, page, fit, sketch!.labels, ix, iy, wide.w, wide.h, pass);
        else mapLabels(deck, page, fit, s, ix, iy, wide.w, wide.h, accent, pass);
        fit(s.takeaway, 0.45, iy + wide.h + 0.12, W - 1.6, 0.62, "body", { bold: true, color: ink });
        creditLine(ink === T.white, 0.45, 7.7, false);
        counter(deck, page, fit, i + 1, total, ink === T.white);
        notes();
        continue;
      }
      const box = await contain(bytes, 7.7, 6.6, !!pass.need);
      const ix = 0.45 + (7.7 - box.w) / 2, iy = 0.45 + (6.6 - box.h) / 2, w = box.w, h = box.h;
      page.addShape(deck.ShapeType.roundRect, { x: ix - 0.1, y: iy - 0.1, w: w + 0.2, h: h + 0.2, rectRadius: 0.2, fill: { color: T.white }, line: { transparency: 100 },
        shadow: { type: "outer", blur: 10, offset: 4, angle: 90, color: "000000", opacity: 0.3 } });
      page.addImage({ data: pass.need ? BLANK : data(box.bytes), x: ix, y: iy, w, h, altText: s.caption });
      if (sketchOnly) sketchLabels(deck, page, fit, sketch!.labels, ix, iy, w, h, pass);
      if (visual?.kind === "map") mapLabels(deck, page, fit, s, ix, iy, w, h, accent, pass);
      const tx = 8.5, tw = W - tx - 0.4;
      pill(deck, page, tx, 0.95, 1.0, ink === T.white ? T.sun : T.night);
      fit(s.heading, tx, 1.2, tw, 2.3, "heading", { display: true, color: ink, valign: "bottom" });
      fit(s.takeaway, tx, 3.75, tw, 3.2, "body", { bold: true, color: ink, valign: "top" });
      creditLine(ink === T.white, 0.45, 7.7, false);
      counter(deck, page, fit, i + 1, total, ink === T.white);
    }
    notes();
  }
  return deck;
}

// ---------- D-195: examples (code and sentences) drawn as real text ----------
const MONO = "Roboto Mono";
/** Colours of an editor's dark theme; never the alarm red. */
const TONES: Record<CodeTone, string> = { plain: "E8E6F0", tag: "FF8F6B", attr: "FFC53D", string: "8FE3A0", comment: "8B8FA8", keyword: "C9A7FF", number: "7CC8FF", punct: "B8BCD0" };
const FILE_NAMES: Record<string, string> = { html: "index.html", htm: "index.html", css: "style.css", javascript: "script.js", js: "script.js", python: "main.py", py: "main.py", pascal: "program.pas", scratch: "Scratch", text: "текст" };
/** Monospace glyphs are 0.6 em wide (Roboto Mono). */
const monoFit = (lines: string[], w: number, h: number, max: number, min = 10) => {
  const cols = Math.max(8, ...lines.map(l => l.length));
  return Math.max(min, Math.min(max, Math.floor(w * 72 / (cols * 0.6)), Math.floor(h * 72 / (Math.max(lines.length, 1) * 1.35))));
};
/** Leading spaces survive every renderer only as non-breaking spaces. */
const keepIndent = (text: string) => text.replace(/^ +/u, m => " ".repeat(m.length));

function windowDots(deck: pptxgen, page: Page, x: number, y: number) {
  ["FF7A50", "FFC53D", "2EC4B6"].forEach((color, n) => page.addShape(deck.ShapeType.ellipse, { x: x + n * 0.24, y, w: 0.15, h: 0.15, fill: { color }, line: { transparency: 100 } }));
}

/** D-237: `english` draws the fixed labels (example, output, AI answer) in English for an English course. */
export function drawExample(deck: pptxgen, page: Page, fit: SlideText, example: SlideExample, x: number, y: number, w: number, h: number, english = false) {
  if (example.kind === "text") return drawTextExample(deck, page, fit, example, x, y, w, h, english);
  const html = /^(html?)$/iu.test(example.language);
  const preview = example.showResult && html && looksLikeHtml(example.source) ? htmlPreview(example.source) : undefined;
  const output = example.showResult && !preview ? example.result.trim() : "";
  const side = !!(preview?.blocks.length || preview?.title) || !!output;
  const codeW = side ? Math.min(w * 0.62, 7.6) : w;
  drawCode(deck, page, example, x, y, codeW, h);
  if (side && preview) drawBrowser(deck, page, preview, FILE_NAMES[example.language] ?? "index.html", x + codeW + 0.3, y, w - codeW - 0.3, h);
  else if (side) drawConsole(deck, page, output, x + codeW + 0.3, y, w - codeW - 0.3, h, english);
}

function drawCode(deck: pptxgen, page: Page, example: SlideExample, x: number, y: number, w: number, h: number) {
  page.addShape(deck.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.18, fill: { color: "1E1B2E" }, line: { transparency: 100 },
    shadow: { type: "outer", blur: 10, offset: 3, angle: 90, color: "000000", opacity: 0.25 } });
  windowDots(deck, page, x + 0.25, y + 0.17);
  const file = FILE_NAMES[example.language] ?? example.language;
  page.addText(file, { x: x + 1.05, y: y + 0.06, w: w - 1.3, h: 0.36, fontFace: MONO, fontSize: 12, color: "B8BCD0", margin: 0, valign: "middle" });
  const lines = example.source.split("\n");
  const numW = lines.length >= 10 ? 0.55 : 0.42;
  const top = y + 0.55, areaW = w - 0.35 - numW, areaH = h - 0.7;
  const size = monoFit(lines, areaW, areaH, 22);
  const lineH = size * 1.35 / 72;
  lines.forEach((line, n) => {
    const ly = top + n * lineH;
    if (example.highlight.some(mark => line.includes(mark))) {
      page.addShape(deck.ShapeType.roundRect, { x: x + 0.1, y: ly, w: w - 0.2, h: lineH, rectRadius: 0.05, fill: { color: "FFC53D", transparency: 78 }, line: { transparency: 100 } });
    }
    page.addText(String(n + 1), { x: x + 0.12, y: ly, w: numW - 0.1, h: lineH, fontFace: MONO, fontSize: Math.max(9, size - 3), color: "6C7086", align: "right", margin: 0, valign: "middle" });
    const runs = codeRuns(example.language, line);
    if (!runs.length) return;
    page.addText(runs.map((run, k) => ({ text: k === 0 ? keepIndent(run.text) : run.text, options: { color: TONES[run.tone] } })),
      { x: x + 0.15 + numW, y: ly, w: areaW, h: lineH, fontFace: MONO, fontSize: size, margin: 0, valign: "middle", wrap: false });
  });
}

const PREVIEW_SIZE: Record<HtmlPreview["blocks"][number]["kind"], number> = { h1: 26, h2: 21, h3: 18, p: 15, li: 15, img: 15, hr: 15 };
function drawBrowser(deck: pptxgen, page: Page, preview: HtmlPreview, file: string, x: number, y: number, w: number, h: number) {
  page.addShape(deck.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.18, fill: { color: T.white }, line: { color: "D5D9E2", width: 1 },
    shadow: { type: "outer", blur: 10, offset: 3, angle: 90, color: "000000", opacity: 0.18 } });
  page.addShape(deck.ShapeType.roundRect, { x, y, w, h: 0.95, rectRadius: 0.18, fill: { color: "E9ECF2" }, line: { transparency: 100 } });
  page.addShape(deck.ShapeType.rect, { x, y: y + 0.6, w, h: 0.35, fill: { color: "E9ECF2" }, line: { transparency: 100 } });
  windowDots(deck, page, x + 0.22, y + 0.2);
  // The tab shows <title>: the child sees where the title tag lives.
  const tabW = Math.min(w - 1.1, 3.0);
  page.addShape(deck.ShapeType.roundRect, { x: x + 0.95, y: y + 0.1, w: tabW, h: 0.38, rectRadius: 0.08, fill: { color: T.white }, line: { transparency: 100 } });
  page.addText(preview.title || file, { x: x + 1.05, y: y + 0.1, w: tabW - 0.2, h: 0.38, fontFace: T.font, fontSize: 11, color: T.ink, margin: 0, valign: "middle", fit: "shrink", wrap: false });
  page.addShape(deck.ShapeType.roundRect, { x: x + 0.2, y: y + 0.55, w: w - 0.4, h: 0.32, rectRadius: 0.16, fill: { color: T.white }, line: { transparency: 100 } });
  page.addText(`file:///…/${file}`, { x: x + 0.35, y: y + 0.55, w: w - 0.7, h: 0.32, fontFace: T.font, fontSize: 10, color: "6B6862", margin: 0, valign: "middle", wrap: false });
  // Without CSS a browser shows the page in its default serif font, as here.
  const left = x + 0.3, width = w - 0.6, top = y + 1.1, room = h - 1.25;
  const lines = (block: HtmlPreview["blocks"][number], size: number) => {
    const chars = block.runs.reduce((n, r) => n + r.text.length, 0) + (block.marker ? 3 : 0);
    const breaks = block.runs.filter(r => r.text === "\n").length;
    return Math.max(1, Math.ceil(chars * 0.5 * size / 72 / (width - (block.kind === "li" ? 0.35 : 0)))) + breaks;
  };
  const height = (block: HtmlPreview["blocks"][number], scale: number) => {
    const size = PREVIEW_SIZE[block.kind] * scale;
    if (block.kind === "img") return 1.15 * scale + 0.1;
    if (block.kind === "hr") return 0.2;
    return lines(block, size) * size * 1.22 / 72 + (block.kind === "li" ? 0.04 : size * 0.55 / 72);
  };
  let scale = 1;
  while (scale > 0.55 && preview.blocks.reduce((n, b) => n + height(b, scale), 0) > room) scale -= 0.05;
  let cy = top;
  for (const block of preview.blocks) {
    const bh = height(block, scale);
    if (cy + bh > top + room + 0.01) break;
    const size = Math.round(PREVIEW_SIZE[block.kind] * scale * 2) / 2;
    if (block.kind === "hr") { page.addShape(deck.ShapeType.line, { x: left, y: cy + 0.08, w: width, h: 0, line: { color: "B0B4BC", width: 1 } }); cy += bh; continue; }
    if (block.kind === "img") {
      const iw = Math.min(width, 1.9 * scale), ih = 1.15 * scale;
      page.addShape(deck.ShapeType.rect, { x: left, y: cy, w: iw, h: ih, fill: { color: "CFE8FF" }, line: { color: "9CC9F5", width: 1 } });
      page.addShape(deck.ShapeType.ellipse, { x: left + iw * 0.68, y: cy + ih * 0.14, w: ih * 0.22, h: ih * 0.22, fill: { color: "FFC53D" }, line: { transparency: 100 } });
      page.addShape(deck.ShapeType.triangle, { x: left + iw * 0.08, y: cy + ih * 0.38, w: iw * 0.55, h: ih * 0.58, fill: { color: "22A66E" }, line: { transparency: 100 } });
      page.addShape(deck.ShapeType.triangle, { x: left + iw * 0.42, y: cy + ih * 0.55, w: iw * 0.5, h: ih * 0.41, fill: { color: "1E7F78" }, line: { transparency: 100 } });
      const alt = block.runs[0]?.text ?? "";
      if (alt && iw + 0.15 < width) page.addText(alt, { x: left + iw + 0.15, y: cy, w: width - iw - 0.15, h: ih, fontFace: "Times New Roman", fontSize: Math.max(9, size - 2), italic: true, color: "6B6862", margin: 0, valign: "middle" });
      cy += bh; continue;
    }
    const heading = block.kind === "h1" || block.kind === "h2" || block.kind === "h3";
    const indent = block.kind === "li" ? 0.35 : 0;
    if (block.marker) page.addText(block.marker, { x: left + 0.05, y: cy, w: 0.3, h: size * 1.22 / 72, fontFace: "Times New Roman", fontSize: size, color: "000000", margin: 0, valign: "top" });
    page.addText(block.runs.map(run => run.text === "\n" ? { text: "", options: { breakLine: true } } : { text: run.text, options: {
      bold: heading || !!run.bold, italic: !!run.italic, color: run.link ? "1A0DAB" : "000000", ...(run.link ? { underline: { style: "sng" as const } } : {}) } }),
    { x: left + indent, y: cy, w: width - indent, h: bh, fontFace: "Times New Roman", fontSize: size, margin: 0, valign: "top", wrap: true });
    cy += bh;
  }
}

function drawConsole(deck: pptxgen, page: Page, output: string, x: number, y: number, w: number, h: number, english = false) {
  page.addShape(deck.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.18, fill: { color: "101318" }, line: { transparency: 100 },
    shadow: { type: "outer", blur: 10, offset: 3, angle: 90, color: "000000", opacity: 0.25 } });
  page.addText(english ? "Output" : "Результат", { x: x + 0.3, y: y + 0.12, w: w - 0.6, h: 0.36, fontFace: T.font, bold: true, fontSize: 13, color: "B8BCD0", margin: 0, valign: "middle" });
  const lines = output.split("\n").slice(0, 14);
  const size = monoFit(lines, w - 0.6, h - 0.8, 20);
  const lineH = size * 1.35 / 72;
  lines.forEach((line, n) => {
    if (line) page.addText(keepIndent(line), { x: x + 0.3, y: y + 0.6 + n * lineH, w: w - 0.6, h: lineH, fontFace: MONO, fontSize: size, color: "8FE3A0", margin: 0, valign: "middle", wrap: false });
  });
}

function drawTextExample(deck: pptxgen, page: Page, fit: SlideText, example: SlideExample, x: number, y: number, w: number, h: number, english = false) {
  page.addShape(deck.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.3, fill: { color: T.white }, line: { transparency: 100 },
    shadow: { type: "outer", blur: 10, offset: 3, angle: 90, color: "000000", opacity: 0.15 } });
  const label = example.language && !/^(text|uk|ukrainian|українськ)/iu.test(example.language) ? example.language : english ? "Example" : "Приклад";
  const lw = Math.min(4.5, 0.5 + measuredWidth(label, 16) / 72 / 0.93);
  page.addShape(deck.ShapeType.roundRect, { x: x + 0.4, y: y + 0.3, w: lw, h: 0.44, rectRadius: 0.22, fill: { color: T.sun }, line: { transparency: 100 } });
  fit(label.charAt(0).toUpperCase() + label.slice(1), x + 0.4, y + 0.3, lw, 0.44, 16, { bold: true, align: "center" });
  // Alex 2026-12-18: a stored text cut mid-word («Далі — розкл») loses its broken tail.
  // D-231: an inline checklist («☐ … ☐ …») is drawn one item per line.
  const source = listLines(withoutBrokenTail(example.source));
  const dialogue = splitDialogue(source, example.result);
  if (dialogue) {
    // The AI's final answer in result («ШІ: таблиця…») is the dialogue's last bubble, not a grey line.
    const merged = dialogue.length > (splitDialogue(source)?.length ?? 0);
    const tail = merged ? 0 : example.result ? Math.min(0.9, h * 0.18) : 0;
    drawDialogue(deck, page, dialogue, x + 0.5, y + 0.9, w - 1.0, h - 1.1 - (tail ? tail + 0.2 : 0));
    if (tail) fit(example.result, x + 0.5, y + h - tail - 0.25, w - 1.0, tail, 22, { color: "5E5A55", valign: "top" });
    return;
  }
  // Alex 2026-12-18: an AI answer given as a table («Ідея | Ціна | …») is drawn as a real table under the request.
  const table = example.result ? splitTable(example.result) : null;
  if (table) {
    const topH = Math.min(1.5, (h - 1.0) * 0.3);
    drawPlainText(page, { ...example, source }, x + 0.5, y + 0.85, w - 1.0, topH);
    drawTable(deck, page, fit, table, x + 0.5, y + 0.95 + topH, w - 1.0, h - 1.15 - topH, english);
    return;
  }
  const choices = splitChoices(source);
  // Alex 2026-12-18: with a big result block the option cards shrank to thin strips with dot-sized letters.
  const resultH = example.result ? Math.min(choices ? 0.9 : 1.6, h * (choices ? 0.18 : 0.32)) : 0;
  const boxW = w - 1.0, boxH = h - 1.0 - resultH - (choices && resultH ? 0.4 : 0.2);
  if (choices) drawChoices(deck, page, fit, choices, example.highlight, x + 0.5, y + 0.9, boxW, boxH);
  else drawPlainText(page, { ...example, source }, x + 0.5, y + 0.85, boxW, boxH);
  if (example.result) fit(example.result, x + 0.5, y + h - resultH - 0.3, boxW, resultH, 22, { color: "5E5A55", valign: "top" });
}

function drawPlainText(page: Page, example: SlideExample, x: number, y: number, boxW: number, boxH: number) {
  const measured = fitSlideText(example.source, boxW, boxH, 36, true) ?? { fontSize: 16 };
  page.addText(highlightParts(example.source, example.highlight).map(part => ({ text: part.text, options: part.marked
    ? { bold: true, color: "D9542B", underline: { style: "heavy" as const, color: "FF7A50" } } : { color: T.ink } })),
  { x, y, w: boxW, h: boxH, fontFace: T.font, fontSize: measured.fontSize, bold: false, margin: 0, valign: "middle", wrap: true });
}

/** Alex 2026-12-18: a chat «Ви: … ШІ: …» as bubbles — the person on the right, the AI on the left. */
function drawDialogue(deck: pptxgen, page: Page, turns: DialogueTurn[], x: number, y: number, w: number, h: number) {
  const gap = 0.1, pad = 0.08, bw = w * 0.86, textW = bw - 0.4;
  const label = (turn: DialogueTurn) => `${turn.speaker}: `;
  const heights = (size: number) => turns.map(turn => {
    const lines = fitSlideText(label(turn) + turn.text, textW, 100, size)?.lines.length ?? 1;
    return lines * size * 1.28 / 72 + pad * 2;
  });
  let size = 22;
  while (size > 10 && heights(size).reduce((a, b) => a + b, 0) + gap * (turns.length - 1) > h) size -= 1;
  let top = y;
  heights(size).forEach((bh, n) => {
    const turn = turns[n]!, bx = turn.user ? x + w - bw : x;
    page.addShape(deck.ShapeType.roundRect, { x: bx, y: top, w: bw, h: bh, rectRadius: 0.18, fill: { color: turn.user ? "FFF1EA" : "F7F4EF" }, line: { color: turn.user ? "FFB59C" : "E7E1D8", width: 1 } });
    page.addText([
      { text: label(turn), options: { bold: true, color: turn.user ? "D9542B" : "13897D" } },
      { text: turn.text, options: { color: T.ink } },
    ], { x: bx + 0.2, y: top, w: textW, h: bh, fontFace: T.font, fontSize: size, margin: 0, valign: "middle", wrap: true });
    top += bh + gap;
  });
}

/** A small «ШІ» label, the table with a coloured header row, and the note under it. */
function drawTable(deck: pptxgen, page: Page, fit: SlideText, table: TextTable, x: number, y: number, w: number, h: number, english = false) {
  const labelH = table.label ? 0.4 : 0, noteH = table.note ? Math.min(0.7, h * 0.16) : 0;
  if (table.label) fit(english ? `${/^(ШІ|Відповідь ШІ|AI)$/u.test(table.label) ? "AI" : table.label} answer:` : `Відповідь ${table.label === "ШІ" || table.label === "Відповідь ШІ" ? "ШІ" : table.label}:`, x, y, w, labelH, 18, { bold: true, color: "13897D", valign: "middle" });
  const top = y + labelH + 0.05, tableH = h - labelH - noteH - (noteH ? 0.15 : 0.05);
  const cols = table.rows[0]!.length, colW = w / cols, rowH = tableH / table.rows.length;
  let size = 20;
  while (size > 10 && table.rows.some(row => row.some(cell => (fitSlideText(cell, colW - 0.2, rowH - 0.1, size)?.fontSize ?? 0) < size))) size -= 1;
  page.addTable(table.rows.map((row, r) => row.map(cell => ({ text: cell, options: r === 0
    ? { bold: true, color: T.ink, fill: { color: "FFE3D6" } }
    : { color: T.ink, fill: { color: r % 2 ? "FFFFFF" : "F7F4EF" } } }))),
  { x, y: top, w, colW: Array(cols).fill(colW), rowH: Array(table.rows.length).fill(rowH), fontFace: T.font, fontSize: size, valign: "middle", margin: 0.08, border: { type: "solid", pt: 1, color: "E7E1D8" } });
  if (table.note) fit(table.note, x, y + h - noteH, w, noteH, 18, { color: "5E5A55", valign: "top" });
}

/** D-223: the question on top, then every answer option on its own card with a letter badge. */
function drawChoices(deck: pptxgen, page: Page, fit: SlideText, choices: Choices, highlight: string[], x: number, y: number, w: number, h: number) {
  const gap = 0.1, stemH = choices.stem ? Math.min(h * 0.26, 1.2) : 0;
  if (choices.stem) fit(choices.stem, x, y, w, stemH, 26, { color: T.ink, valign: "middle" });
  const top = y + (stemH ? stemH + 0.15 : 0), rows = choices.options.length;
  const rowH = Math.min(1.25, (y + h - top - gap * (rows - 1)) / rows);
  const badge = Math.max(0.3, Math.min(0.62, rowH - 0.12)), textW = w - badge - 0.6;
  const size = Math.min(...choices.options.map(option => fitSlideText(option.text, textW, rowH - 0.16, 24)?.fontSize ?? 14));
  choices.options.forEach((option, n) => {
    const oy = top + n * (rowH + gap);
    // The highlight may quote the option with its letter: «Б) Відкрию посилання…».
    const marked = highlight.map(mark => mark.trim().replace(/^[А-ЕA-F1-6]\)\s*/u, "")).some(mark => mark && option.text.includes(mark));
    page.addShape(deck.ShapeType.roundRect, { x, y: oy, w, h: rowH, rectRadius: 0.16, fill: { color: marked ? "FFF1EA" : "F7F4EF" }, line: { color: marked ? "FF7A50" : "E7E1D8", width: 1.25 } });
    page.addShape(deck.ShapeType.ellipse, { x: x + 0.22, y: oy + (rowH - badge) / 2, w: badge, h: badge, fill: { color: marked ? "FF7A50" : T.sun }, line: { transparency: 100 } });
    page.addText(option.letter, { x: x + 0.22, y: oy + (rowH - badge) / 2, w: badge, h: badge, fontFace: T.font, fontSize: Math.max(11, Math.round(badge * 30)), bold: true, color: T.ink, align: "center", valign: "middle", margin: 0 });
    page.addText(option.text, { x: x + badge + 0.42, y: oy, w: textW, h: rowH, fontFace: T.font, fontSize: size, bold: marked, color: T.ink, margin: 0, valign: "middle", wrap: true });
  });
}
