/**
 * D-228 (Alex 2026-12-18: «курс перший, але він має стати топом»): what an adult course module carries
 * to the adult courses channel besides the video. Pure functions, no AI and no paid service:
 * - our own subtitles (SRT) from the exact narration and the real length of every slide;
 * - the description: what the module teaches, the requests from its slides ready to copy
 *   (the module's cheat sheet), chapters and the channel footer.
 */
import { subscribeUrl } from "./subscribe-call";
import { CHAPTERS_HEADING, DESCRIPTION_LIMIT, withChapters } from "./youtube-metadata";
import { publicTextProblem } from "./youtube-public-text";
import { KIDS_CHANNEL_URL } from "./adult-channel";

export interface CaptionSlide { narration: string; seconds: number }

const CUE_CHARS = 84; // two lines of about 42 characters, the usual subtitle size
const MIN_CUE_SECONDS = 1.2;

/** Sentences of a narration, long ones cut at commas or spaces so a cue fits on two lines. */
export function captionChunks(text: string): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?…]+[.!?…]+["»”)]*|[^.!?…]+$/gu)?.map(s => s.trim()).filter(Boolean) ?? [clean];
  const out: string[] = [];
  for (const sentence of sentences) {
    let rest = sentence;
    while (rest.length > CUE_CHARS) {
      const window = rest.slice(0, CUE_CHARS + 1);
      const comma = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "), window.lastIndexOf(" — "));
      const cut = comma > CUE_CHARS * 0.4 ? comma + 1 : window.lastIndexOf(" ") > 0 ? window.lastIndexOf(" ") : CUE_CHARS;
      out.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}

function stamp(seconds: number) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000), m = Math.floor(ms / 60_000) % 60, s = Math.floor(ms / 1000) % 60, r = ms % 1000;
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(h)}:${two(m)}:${two(s)},${String(r).padStart(3, "0")}`;
}

/** Two balanced lines for a cue longer than one line. */
function twoLines(text: string) {
  if (text.length <= 42) return text;
  const mid = Math.floor(text.length / 2);
  const left = text.lastIndexOf(" ", mid), right = text.indexOf(" ", mid);
  const at = left < 0 ? right : right < 0 ? left : mid - left <= right - mid ? left : right;
  return at > 0 ? `${text.slice(0, at)}\n${text.slice(at + 1)}` : text;
}

/**
 * SRT for the whole video. Each slide is on screen for `seconds` (its narration plus the pause after
 * it); its cues share the spoken part (`seconds - pause`) by the length of their text. `offset`: the
 * brand intro before the first slide.
 */
export function captionsSrt(slides: CaptionSlide[], pause: number, offset = 0): string {
  const cues: string[] = [];
  let start = offset;
  for (const slide of slides) {
    const chunks = captionChunks(slide.narration);
    const spoken = Math.max(slide.seconds - pause, MIN_CUE_SECONDS * Math.max(1, chunks.length));
    const total = chunks.reduce((sum, c) => sum + c.length, 0) || 1;
    let at = start;
    for (const chunk of chunks) {
      const length = spoken * chunk.length / total;
      cues.push(`${cues.length + 1}\n${stamp(at)} --> ${stamp(at + length - 0.05)}\n${twoLines(chunk)}\n`);
      at += length;
    }
    start += slide.seconds;
  }
  return cues.join("\n");
}

export interface ModuleSlide {
  heading?: string;
  takeaway?: string;
  example?: { kind?: string; source?: string; language?: string } | null;
}

/** Labels of examples that are requests a viewer can copy (not quizzes, "what is missing?" or dialogues). */
const COPYABLE = /^(приклад|заготовка|покращена версія|прийом|запит|шаблон|example|template|prompt|improved version|technique|request)$/iu;
/** A plain «приклад» may be only a part of a request (a role, a context): it must ask for something. */
const WHOLE = /^(заготовка|покращена версія|прийом|шаблон|template|improved version|technique)$/iu;
const ASKS = /(^|[\s.,—])(склади|напиши|поясни|перепиши|згрупуй|сплануй|порівняй|знайди|зроби|придумай|запропонуй|постав|перевір|переклади|скороти|допоможи|залиш|підготуй|оціни|розпиши|дай|намалюй|опиши|виправ|покажи|підбери|розбери|створи)\p{L}*|\b(write|explain|rewrite|group|plan|compare|find|make|suggest|check|translate|shorten|help|prepare|rate|draw|describe|fix|show|pick|create|list|draft|summari[sz]e|give)\b/iu;

/** D-228: the module's cheat sheet: the requests shown on its slides, ready to copy (at most 8). */
export function modulePrompts(slides: ModuleSlide[]): string[] {
  const out: string[] = [];
  for (const slide of slides) {
    const example = slide.example;
    const text = example?.source?.replace(/\s+/g, " ").trim();
    if (!text || example?.kind !== "text" || !COPYABLE.test(example.language?.trim() ?? "")) continue;
    if (/^(Ви|Я|ШІ|ChatGPT|You|I|AI)\s*:/u.test(text) || /\s(ШІ|ChatGPT|AI)\s*:/u.test(text) || /\bА\)\s.*\bБ\)\s/u.test(text) || /\bA\)\s.*\bB\)\s/u.test(text)) continue;
    if (/^(Було|Стало|Before|After)\s*:|^\d+\)/u.test(text)) continue;
    if (!WHOLE.test(example.language?.trim() ?? "") && !ASKS.test(text)) continue;
    if (text.length < 25 || text.length > 320 || publicTextProblem(text, "description", [], true)) continue;
    if (out.some(t => t === text)) continue;
    out.push(text);
    if (out.length === 8) break;
  }
  return out;
}

/**
 * Alex 2026-12-25: on @AI-TUTOR-EDU the author is introduced by his experience, not as «a dad making
 * lessons» (that story belongs to the children's channel). Facts only from his own words.
 */
export const AUTHOR_NOTE = "Автор курсу — ІТ-спеціаліст з понад 30-річним досвідом в enterprise-проєктах, із них понад 12 років у бізнес-аналізі в ІТ. Він професійно працює з інструментами штучного інтелекту й ділиться власним практичним досвідом. Це не офіційна програма навчання й не матеріал компаній, які створюють ці сервіси.";
export const AUTHOR_NOTE_EN = "The author is an IT specialist with over 30 years on enterprise projects, more than 12 of them in IT business analysis. He works with AI tools professionally and shares his own hands-on experience. This is not an official curriculum and not material from the companies behind these services.";
const SUBSCRIBE = `Підписуйтеся на канал, щоб не пропустити наступні модулі: ${subscribeUrl("AI-TUTOR-EDU")}`;
const SUBSCRIBE_EN = `Subscribe so you don't miss the next modules: ${subscribeUrl("AI-TUTOR-EDU")}`;

export const ADULT_FOOTER = `Канал AI Tutor Edu: короткі практичні курси про штучний інтелект і цифрову безпеку для дорослих, українською. ${SUBSCRIBE}\n${AUTHOR_NOTE}\nУроки для дітей шкільного віку: ${KIDS_CHANNEL_URL}`;

/** D-235: the English channel footer (English course versions, adapted for an English-speaking audience). */
export const ADULT_FOOTER_EN = `AI Tutor Edu: short practical courses on artificial intelligence and online safety for adults. ${SUBSCRIBE_EN}\n${AUTHOR_NOTE_EN}`;

/**
 * Alex 2026-12-25: the lines of the old texts (videos and playlists already on the channel) and what
 * takes their place. Applied once to every video and playlist of @AI-TUTOR-EDU; the rest stays as is.
 */
const OLD_LINES: [RegExp, string][] = [
  [/Курс підготував тато, а не сертифікований викладач; це не офіційна програма навчання й не матеріал компаній, які створюють ці сервіси\./gu, AUTHOR_NOTE],
  [/Курс підготував тато, а не сертифікований викладач; це не офіційна програма навчання\./gu, AUTHOR_NOTE.replace(/ Це не офіційна[^.]*\./u, " Це не офіційна програма навчання.")],
  [/This course was made by a dad, not a certified teacher; it is not an official curriculum and not material from the companies behind these services\./gu, AUTHOR_NOTE_EN],
  [/This course was made by a dad, not a certified teacher; it is not an official curriculum\./gu, AUTHOR_NOTE_EN.replace(/ This is not an official[^.]*\./u, " This is not an official curriculum.")],
  [/Підписуйтеся, щоб не пропустити наступні модулі\.|Підписуйтеся на канал, щоб не пропустити наступні модулі: скоро тут буде багато цікавого\./gu, SUBSCRIBE],
  [/Subscribe so you don't miss the next modules(?:\.|: much more is coming soon\.)/gu, SUBSCRIBE_EN],
];

/** The text with the old «dad, not a certified teacher» lines replaced; the same text when it has none. */
export function withAuthorNote(text: string): string {
  return OLD_LINES.reduce((t, [old, next]) => t.replace(old, next), text);
}

const DISCLAIMER = "Відповіді штучного інтелекту можуть містити помилки: важливі факти, дати й суми перевіряйте в надійних джерелах.";
const DISCLAIMER_EN = "AI answers can contain mistakes: check important facts, dates and amounts in reliable sources.";

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** The chapters within a size: the shortest parts join the one before them; at least three stay (YouTube's minimum). */
function chaptersWithin(chapters: string, size: number): string {
  const [heading, ...lines] = chapters.split("\n");
  const at = (line: string) => line.split(" ")[0]!.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
  while (lines.length > 3 && bytes([heading, ...lines].join("\n")) > size) {
    let shortest = 1;
    for (let i = 2; i < lines.length - 1; i++) if (at(lines[i + 1]!) - at(lines[i]!) < at(lines[shortest + 1]!) - at(lines[shortest]!)) shortest = i;
    lines.splice(shortest, 1);
  }
  return [heading, ...lines].join("\n");
}

/** Room kept after the module's first line for the takeaways and a few requests to copy (bytes). */
const BODY_ROOM = 1500;

/**
 * A module description with its chapters. The footer is never cut: the shortest chapters join their
 * neighbours and the last requests are left out, so that all three parts fit.
 */
export function withModuleChapters(description: string, chapters: string): string {
  if (!chapters) return description;
  const tail = description.includes(DISCLAIMER_EN) ? DISCLAIMER_EN : DISCLAIMER;
  const [head = "", end = ""] = description.split(tail);
  const room = DESCRIPTION_LIMIT - bytes(tail + end) - Math.min(bytes(head), bytes(head.split("\n")[0]!) + BODY_ROOM) - 16;
  // A list left without a single item loses its heading too.
  return withChapters(description, chaptersWithin(chapters, room), tail).replace(/\n\n[^\n]*:\n…(?=\n\n)/u, "");
}

/**
 * Until 2026-12-27 long chapters cut the end of a module description off: the subscribe link and the
 * author's introduction. Puts that end back; any other text (whole, or not a module's) stays the same.
 */
export function withModuleFooter(text: string): string {
  const at = text.indexOf(CHAPTERS_HEADING);
  if (at < 0 || text.includes(ADULT_FOOTER) || text.includes(ADULT_FOOTER_EN)) return text;
  const head = text.slice(0, at).trim();
  const en = /^Module \d+\./u.test(head);
  if (!head.endsWith("\n…") || !(en || /^Модуль \d+\./u.test(head))) return text;
  const end = en ? [DISCLAIMER_EN, "AI Tutor Edu: short"] : [DISCLAIMER, "Канал AI Tutor Edu:"];
  const starts = end.map(line => head.indexOf(line)).filter(i => i >= 0);
  const body = head.slice(0, starts.length ? Math.min(...starts) : -1).trim();
  return withModuleChapters([body, end[0], en ? ADULT_FOOTER_EN : ADULT_FOOTER].join("\n\n"), text.slice(at).trim());
}

/** The description of a module video (chapters are added by the caller, they need the audio lengths). */
export function moduleDescription(input: { title: string; course: string; slides: ModuleSlide[]; en?: boolean }): string {
  const all = [...new Set(input.slides.map(s => s.takeaway?.replace(/\s+/g, " ").trim() ?? "").filter(t => t && !publicTextProblem(t, "description", [], true)))];
  // Six points spread over the whole module, not just its opening.
  const takeaways = all.length <= 6 ? all : Array.from({ length: 6 }, (_, i) => all[Math.round(i * (all.length - 1) / 5)]!);
  const prompts = modulePrompts(input.slides);
  if (input.en) return [
    `${input.title}: a module of the course "${input.course}".`,
    takeaways.length ? `What you will take away:\n${takeaways.map(t => `• ${t}`).join("\n")}` : "",
    prompts.length ? `Prompts from the video to copy and try (put in your own details):\n${prompts.map((p, i) => `${i + 1}) ${p}`).join("\n")}` : "",
    DISCLAIMER_EN,
    ADULT_FOOTER_EN,
  ].filter(Boolean).join("\n\n");
  const parts = [
    `${input.title} — модуль курсу «${input.course}».`,
    takeaways.length ? `Що ви винесете з цього модуля:\n${takeaways.map(t => `• ${t}`).join("\n")}` : "",
    prompts.length ? `Запити з відео, які можна скопіювати й спробувати (підставте свої дані):\n${prompts.map((p, i) => `${i + 1}) ${p}`).join("\n")}` : "",
    DISCLAIMER,
    ADULT_FOOTER,
  ];
  return parts.filter(Boolean).join("\n\n");
}

export function moduleTags(title: string, course: string, en = false): string[] {
  const base = en
    ? ["artificial intelligence", "ChatGPT", "AI for beginners", "ChatGPT course", "how to use ChatGPT", "ChatGPT tutorial", "AI Tutor Edu"]
    : ["штучний інтелект", "ChatGPT", "ШІ для початківців", "курс ChatGPT українською", "як користуватися ChatGPT", "AI Tutor Edu"];
  const words = `${course} ${title.replace(/^\s*(Модуль|Module)\s*\d+\.\s*/iu, "")}`.split(/[:,.«»—]+/u).map(w => w.trim()).filter(w => w.length > 3 && w.length < 40);
  const tags = [...new Set([...base, ...words])].filter(t => !publicTextProblem(t, "tag", [], true));
  const out: string[] = [];
  for (const t of tags) if ([...out, t].join(",").length <= 450) out.push(t);
  return out;
}
