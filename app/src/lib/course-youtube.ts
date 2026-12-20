/**
 * D-228 (Alex 2026-12-18: «курс перший, але він має стати топом»): what an adult course module carries
 * to the adult courses channel besides the video. Pure functions, no AI and no paid service:
 * - our own subtitles (SRT) from the exact narration and the real length of every slide;
 * - the description: what the module teaches, the requests from its slides ready to copy
 *   (the module's cheat sheet), chapters and the channel footer.
 */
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

export const ADULT_FOOTER = `Канал AI Tutor Edu: короткі практичні курси про штучний інтелект і цифрову безпеку для дорослих, українською. Підписуйтеся, щоб не пропустити наступні модулі.\nКурс підготував тато, а не сертифікований викладач; це не офіційна програма навчання й не матеріал компаній, які створюють ці сервіси.\nУроки для дітей шкільного віку: ${KIDS_CHANNEL_URL}`;

/** D-235: the English channel footer (English course versions, adapted for an English-speaking audience). */
export const ADULT_FOOTER_EN = "AI Tutor Edu: short practical courses on artificial intelligence and online safety for adults. Subscribe so you don't miss the next modules.\nThis course was made by a dad, not a certified teacher; it is not an official curriculum and not material from the companies behind these services.";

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
    "AI answers can contain mistakes: check important facts, dates and amounts in reliable sources.",
    ADULT_FOOTER_EN,
  ].filter(Boolean).join("\n\n");
  const parts = [
    `${input.title} — модуль курсу «${input.course}».`,
    takeaways.length ? `Що ви винесете з цього модуля:\n${takeaways.map(t => `• ${t}`).join("\n")}` : "",
    prompts.length ? `Запити з відео, які можна скопіювати й спробувати (підставте свої дані):\n${prompts.map((p, i) => `${i + 1}) ${p}`).join("\n")}` : "",
    "Відповіді штучного інтелекту можуть містити помилки: важливі факти, дати й суми перевіряйте в надійних джерелах.",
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
