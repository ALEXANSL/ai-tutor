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

/** What the voice says on the title slide (about 8–12 seconds). */
export function coverNarration(title: string, promise: string[] = []) {
  if (!promise.length) return `Тема уроку — «${title}». Почнімо!`;
  return `«${title}». За ці хвилини ти дізнаєшся: ${joined(promise)}. Почнімо!`;
}

export const OUTRO_HEADING = "Що далі?";
export const CHANNEL_HANDLE = "youtube.com/@AI-TUTOR-UA";

/** The last slide: an invitation to watch the subject's other lessons one after another. */
export function outroSlide() {
  return {
    outro: true as const, heading: OUTRO_HEADING,
    takeaway: "Більше уроків з цього предмета — у плейлисті на каналі AI-TUTOR",
    caption: "", visualType: "none" as const, visual: { kind: "none" as const },
    places: [], photoQuery: "", imagePrompt: "", diagram: { layout: "cards" as const, items: [] },
    narration: "Хочеш дізнатися ще більше? Інші уроки з цього предмета зібрані разом у плейлисті на каналі AI-TUTOR. Увімкни його й дивись уроки один за одним. До зустрічі!",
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
