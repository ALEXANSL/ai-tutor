/**
 * D-162 (Alex 2026-12-06): «Від автора» — a short narrated video about the lessons that just
 * appeared on the channel, in its own playlist, with comments allowed (not "made for kids").
 * Pure functions (no I/O): the slide plan of the video, its title and description.
 */
import type { LessonSlide, LessonSlidePlan, SlideVisual } from "./lesson-slide-plan";
import { FAMILY_STORY, FEEDBACK_LINE, SUBSCRIBE_LINE, prettySubject, videoTitle, withoutParagraphNumbers } from "./youtube-metadata";

export const AUTHOR_PLAYLIST = "Від автора";
export const AUTHOR_PLAYLIST_ABOUT = [
  "Короткі ролики від автора каналу: які нові уроки з'явилися і чого вони навчать.",
  "Під цими роликами коментарі відкриті: напишіть, які теми додати, що вийшло зрозуміло, а що варто пояснити інакше.",
  FAMILY_STORY,
].join("\n\n");

/** At least this many new lessons, or the oldest one has waited this long, before a video is made.
 * D-192 (statistics 15.11–13.12): eight daily «Нові уроки» videos got 17 views in all and were
 * watched for seconds; now one weekly video about the week's lessons. */
export const DIGEST_MIN_LESSONS = 20;
export const DIGEST_MAX_WAIT_MS = 7 * 24 * 3600_000;
/** More lessons than this are named in the description but only these get a slide each. */
export const DIGEST_MAX_SLIDES = 8;

export interface DigestLesson { id: string; title: string; subject: string | null; videoId: string; visual?: SlideVisual }
export interface DigestScript { title: string; intro: string; briefs: string[]; outro: string }

const say = (text: string) => withoutParagraphNumbers(text.replace(/[<>*_#]/g, "").replace(/\s+/g, " ")).trim();

function slide(heading: string, takeaway: string, narration: string, visual: SlideVisual | undefined, extra: Partial<LessonSlide> = {}): LessonSlide {
  const pictured = visual?.path && visual.kind !== "none" && visual.kind !== "diagram";
  return {
    heading, takeaway, caption: takeaway, narration,
    visualType: pictured ? (visual.kind === "map" ? "map" : "photo") : "none",
    places: [], photoQuery: "", imagePrompt: "", diagram: { layout: "cards", items: [] },
    visual: pictured ? visual : { kind: "none" }, looked: true, reading: true, ...extra,
  };
}

/** The plan the ordinary lesson pipeline turns into slides, voice and an MP4. Pictures come from
 * the lessons themselves (no new image is generated), so the video costs only its voice. */
export function digestPlan(lessons: DigestLesson[], script: DigestScript): LessonSlidePlan {
  const shown = lessons.slice(0, DIGEST_MAX_SLIDES);
  const subjects = [...new Set(lessons.map(l => l.subject).filter((s): s is string => !!s).map(prettySubject))];
  return {
    slides: [
      slide("Нові уроки на каналі", subjects.join(" · ") || "ШІ-Репетитор", say(script.intro), shown.find(l => l.visual?.path)?.visual, { cover: true }),
      ...shown.map((l, i) => slide(videoTitle(l.title), l.subject ? prettySubject(l.subject) : "Новий урок", say(script.briefs[i] ?? ""), l.visual)),
      slide("Чекаємо ваших побажань", "Напишіть під цим відео", say(script.outro), undefined),
    ].filter(s => s.narration),
  };
}

/** The script with every lesson briefed; a missing or empty brief falls back to the lesson's title. */
export function completeScript(lessons: DigestLesson[], script: DigestScript): DigestScript {
  const briefs = lessons.slice(0, DIGEST_MAX_SLIDES).map((l, i) => say(script.briefs[i] ?? "") || `Новий урок: ${videoTitle(l.title)}.`);
  const outro = /побажан/iu.test(script.outro) ? script.outro : `${script.outro} Свої побажання ви можете залишити під цим відео.`.trim();
  const outroWithSubscribe = /підпис/iu.test(outro) ? outro : `${outro} Підписуйтеся на канал, щоб не пропустити нові уроки.`;
  const title = say(script.title).slice(0, 70) || "Нові уроки на каналі";
  return { title, intro: say(script.intro) || "Привіт! Це ШІ-Репетитор. На каналі з'явилися нові уроки.", briefs, outro: say(outroWithSubscribe) };
}

export function digestTitle(script: DigestScript) {
  const t = videoTitle(script.title);
  return /нов/iu.test(t) ? t : `Нові уроки: ${t}`.slice(0, 100);
}

/** Who the video is for, what is new (with links to each lesson), the family story, the comments invitation. */
export function digestDescription(lessons: DigestLesson[], script: DigestScript) {
  return [
    say(script.intro),
    `Нові уроки:\n${lessons.map(l => `• ${videoTitle(l.title)}${l.subject ? ` (${prettySubject(l.subject)})` : ""} — https://youtu.be/${l.videoId}`).join("\n")}`,
    "Свої побажання, ідеї нових тем і зауваження залишайте в коментарях під цим відео — ми їх читаємо.",
    FAMILY_STORY,
    `${SUBSCRIBE_LINE}\n${FEEDBACK_LINE}`,
  ].join("\n\n").slice(0, 4800);
}
