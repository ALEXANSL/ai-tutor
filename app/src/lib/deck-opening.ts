/**
 * D-176 (Alex 2026-12-08, YouTube statistics): viewers of long lessons left within the first
 * 10–40 seconds, and viewers who came from a playlist watched four times longer. So the title
 * slide promises what the child will learn (instead of a bare «Тема уроку — …»), and every lesson
 * ends with a short slide that invites the viewer to the subject's playlist.
 */

/** A promise item reads inside a sentence: «ти дізнаєшся: як утворюється вітер, …». */
function cleanItem(item: string) {
  let text = item.replace(/\s+/g, " ").trim().replace(/[.;:!]+$/u, "").trim();
  // A question word at the start is lowercased; a name («Афіни…») keeps its capital.
  text = text.replace(/^(Що|Як|Чому|Де|Коли|Хто|Який|Яка|Яке|Які|Навіщо|Звідки|Куди|Скільки|Чим|Чого|Кого|Яким|Якою|Яких)(?=\s)/u, w => w.toLowerCase());
  return text.length > 80 ? "" : text;
}

/** Up to three short «що дізнаєшся» items: the council's promise, else its first «know» goals. */
export function lessonPromise(brief: { promise?: string[]; goals?: { know?: string[] } } | undefined) {
  const source = brief?.promise?.length ? brief.promise : brief?.goals?.know ?? [];
  return [...new Set(source.map(cleanItem).filter(Boolean))].slice(0, 3);
}

function joined(items: string[]) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} і ${items[items.length - 1]}`;
}

/** D-203: who a course module speaks to (absent: a child's lesson in Ukrainian). */
export interface DeckVoiceOptions { audience?: "adult"; language?: "en"; news?: unknown }

/** What the voice says on the title slide (about 8–12 seconds). */
export function coverNarration(title: string, promise: string[] = [], course: DeckVoiceOptions = {}) {
  if (course.language === "en") {
    const list = promise.length < 2 ? promise.join("") : `${promise.slice(0, -1).join(", ")} and ${promise[promise.length - 1]}`;
    return promise.length ? `“${title}”. In the next few minutes you will learn ${list}. Let’s begin.` : `“${title}”. Let’s begin.`;
  }
  if (course.audience === "adult") return promise.length ? `«${title}». За ці хвилини ви дізнаєтеся: ${joined(promise)}. Почнімо.` : `«${title}». Почнімо.`;
  if (!promise.length) return `Тема уроку — «${title}». Почнімо!`;
  return `«${title}». За ці хвилини ти дізнаєшся: ${joined(promise)}. Почнімо!`;
}

export const OUTRO_HEADING = "Що далі?";
export const CHANNEL_HANDLE = "youtube.com/@AI-TUTOR-UA";
/** D-203: adult course modules lead to the adult channel, never to the children's one. */
export const ADULT_CHANNEL_HANDLE = "youtube.com/@AI-TUTOR-EDU";
export const channelHandle = (course: DeckVoiceOptions = {}) => course.audience === "adult" ? ADULT_CHANNEL_HANDLE : CHANNEL_HANDLE;

/** D-224 (Alex 2026-12-18): the voice says the channel name as words («Ей-Ай Тьютор Еду»), never letter by letter; the screen keeps AI-TUTOR-EDU. */
/** The last slide: an invitation to watch the subject's other lessons one after another
 * (D-203: for a course module, the next module of the course). */
export function outroSlide(course: DeckVoiceOptions = {}) {
  // D-237 (2026-12-21): the weekly news issue is not a course module; its fact check rightly
  // failed the first issue for an ending about «the next modules of this course» and checklists.
  const text = course.news
    ? { heading: OUTRO_HEADING, takeaway: "Новини ШІ щотижня — у плейлисті на каналі AI-TUTOR-EDU",
      narration: "Головні новини штучного інтелекту виходять щопонеділка в плейлисті «Новини ШІ щотижня» на каналі Ей-Ай Тьютор Еду. Посилання на всі джерела — в описі під відео. Підпишіться на канал, щоб не пропустити наступний випуск. До зустрічі в наступному випуску." }
    : course.language === "en"
    ? { heading: "What’s next?", takeaway: "The next modules of this course are in the playlist on the AI-TUTOR-EDU channel",
      narration: "Want to go further? The next modules of this course are in one playlist on the A I Tutor Edu channel. Watch them in order and put each checklist into practice. If this module helped you, subscribe to the channel so you don’t miss the next one. See you in the next module." }
    : course.audience === "adult"
      ? { heading: OUTRO_HEADING, takeaway: "Наступні модулі курсу — у плейлисті на каналі AI-TUTOR-EDU",
        narration: "Наступні модулі цього курсу зібрані в одному плейлисті на каналі Ей-Ай Тьютор Еду. Дивіться їх по черзі й одразу застосовуйте чек-листи на практиці. Якщо модуль був корисним, підпишіться на канал, щоб не пропустити нові. До зустрічі в наступному модулі." }
      : { heading: OUTRO_HEADING, takeaway: "Більше уроків з цього предмета — у плейлисті на каналі AI-TUTOR",
        narration: "Хочеш дізнатися ще більше? Інші уроки з цього предмета зібрані разом у плейлисті на каналі Ей-Ай Тьютор. Увімкни його й дивись уроки один за одним. А щоб не пропустити нові, підпишись на канал або попроси про це батьків. До зустрічі!" };
  return {
    outro: true as const, ...text,
    caption: "", visualType: "none" as const, visual: { kind: "none" as const },
    places: [], photoQuery: "", imagePrompt: "", diagram: { layout: "cards" as const, items: [] },
  };
}

export const PLAYLIST_MARK = "▶ Усі уроки";

/** The playlist's address, as people open it. */
export function playlistUrl(playlistId: string) {
  return `https://www.youtube.com/playlist?list=${playlistId}`;
}

/** The video description with one line leading to the subject's playlist, right after the first
 * paragraph (what YouTube shows before «…більше»). A line for another playlist is replaced. */
export function withPlaylistLink(description: string, playlistId: string, playlistTitle: string, limit = 4800) {
  const line = `${PLAYLIST_MARK} «${playlistTitle.trim()}» підряд: ${playlistUrl(playlistId)}`;
  const text = description.trim();
  if (text.includes(line)) return description;
  const without = text.split("\n").filter(l => !l.startsWith(PLAYLIST_MARK)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const bytes = (t: string) => new TextEncoder().encode(t).length;
  if (bytes(without) + bytes(line) + 2 > limit) return description;
  const cut = without.indexOf("\n\n");
  return cut < 0 ? [without, line].filter(Boolean).join("\n\n") : `${without.slice(0, cut)}\n\n${line}${without.slice(cut)}`;
}

/** D-176: the brand intro is a few seconds long; a bigger file is surely not a 2–3 s clip. */
export const INTRO_MAX_BYTES = 50 * 1024 * 1024;
/** Where the family's brand intro files live in the private video bucket. */
export const introPathPrefix = (family: string) => `${family}/brand/intro-`;
