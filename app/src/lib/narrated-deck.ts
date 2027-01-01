import type { LessonSlidePlan } from "./lesson-slide-plan";
import type { DeckTeamState } from "./deck-team";
import type { MathDeckFormat } from "./math-deck";
import type { CourseMedia } from "./course-media";
import type { DeckShort } from "./youtube-short";
import type { ReleaseGate } from "./release-gate";
/** D-203: a module of a course from «Майстерня курсів»: stricter review and less filler; for adults
 * and/or in English when set; with the author's own screenshots. Absent for an ordinary lesson. */
export interface DeckCourse { audience?: "adult"; language?: "en"; media?: CourseMedia[]; /** D-226: 1-based module number of an adult course. */ module?: number; /** D-237: a weekly AI news issue (adult channel), its issue id. */ news?: { issueId: string } }
/** D-226 (Alex 2026-12-18): YouTube sorts by upload time, so an adult course module says which one it is:
 * «Модуль 3. Переклад і листи» (EN: "Module 3. …"). Children's lessons stay unnumbered (D-173). */
export function courseModuleTitle(title: string, module: number, language?: "en") {
  const bare = title.replace(/^\s*(?:модуль|module)\s*\d+\s*[.:,\-–—)]*\s*/iu, "").trim();
  return `${language === "en" ? "Module" : "Модуль"} ${module}. ${bare}`;
}
export const isAdultDeck = (deck: Pick<NarratedDeck, "generated">) => deck.generated?.course?.audience === "adult";
/** D-237: a weekly AI news issue for @AI-TUTOR-EDU. */
export const isNewsDeck = (deck: Pick<NarratedDeck, "generated">) => !!deck.generated?.course?.news;
export const isEnglishDeck = (deck: Pick<NarratedDeck, "generated">) => deck.generated?.course?.language === "en";
/** D-159: what kind of maths module a deck is. */
export interface MathDeckInfo { format: MathDeckFormat; problems?: string[]; figures?: Record<string, { path: string; alt: string }> }
export interface DeckSlide {
  notes: string;
  narration: string;
  ready: boolean;
  /** Alex 2026-12-07: what the listener found wrong in the kept recording (only when every take had a problem). */
  voiceIssues?: string[];
}
/** D-246: a problem a vision model saw on a finished slide (numbered from 1). */
export type SlideCheckIssue = { slide: number; kind: "overflow" | "overlap" | "contrast" | "broken_word" | "other" | "content"; problem: string; fix: string };
export type SlideCheckState = { next: number; pages?: number; issues: SlideCheckIssue[]; done?: true };

export interface NarratedDeck {
  title: string;
  /** D-210: automatic restarts of a stopped presentation by the supervisor. */
  autoRecovery?: { count: number; at: string };
  /** D-217: the parent stopped its preparation; the supervisor never restarts it, only «Продовжити» does. */
  parentStopped?: boolean;
  subjectId: string;
  topicId?: string | null;
  driveId: string;
  /** D-197: the parent's wishes for the voice-over of their own PPTX (slides stay as they are). */
  wishes?: string;
  generated?: { href: string; wishes: string; source?: string; standaloneCourse?: boolean; revisionNotes?: string; previousOutline?: string; layoutOnly?: boolean; layoutChecked?: true; plan?: LessonSlidePlan; pptxBucket?: "lesson-presentations"; pptxReady?: boolean; team?: DeckTeamState;
    /** D-265: the pages of the school textbook the lesson is made from; null — looked for and not found. */
    textbook?: { materialId: string; title: string; pages: number[] } | null;
    /** D-159: a maths module (theory, textbook problems or a summary); absent for an ordinary lesson. */
    math?: MathDeckInfo;
    /** D-203: a course module (see DeckCourse). */
    course?: DeckCourse;
    /** D-246: the check of the finished slides (rendered PDF) before the voice; reset on every new PPTX. */
    slideCheck?: SlideCheckState;
    /** D-246: 1 once the on-screen text was shortened after a check; the next check only records. */
    checkRound?: 1;
    /** D-266: how many times the finished slides were sent back because of what is on them, not how it is laid out. */
    eyeRounds?: number;
    /** D-267: the finished slides already looked at without a remark; a second look reads only the others. */
    eyed?: string[] };
  /** D-265: the reviewer's gate between the written plan and pictures, voice and YouTube. */
  gate?: ReleaseGate | null;
  slides: DeckSlide[];
  state: "processing" | "ready" | "error";
  published: boolean;
  revision: number;
  /** `timeouts`: the failures that were requests cut off by time (each may have been charged). */
  retry?: { failures: number; timeouts?: number; reason: string; at: string } | null;
  retryPolicyVersion?: number;
  audioLookupRecovered?: boolean;
  error: string;
  /** D-148: chosen once before the first slide is voiced. "openai" when the ElevenLabs monthly
   * characters left are fewer than the deck needs, so one lesson never mixes two voices. */
  voice?: "elevenlabs" | "openai";
  /** D-148: the ElevenLabs voice of this lesson (the family default when the deck started voicing). */
  voiceId?: string;
  /** D-148: why the backup voice was used — characters left vs needed, for the parent's warning. */
  voiceNote?: { left: number; needed: number; at: string } | null;
  /** Server-rendered MP4 (ADR-049): queued automatically once every slide is narrated. */
  /** `intro`: seconds of the channel's brand intro in front of the slides (D-176). */
  video?: { state: "pending" | "ready" | "error"; error?: string; bytes?: number; at?: string; runId?: string; rendered?: number; intro?: number;
    /** D-245: seconds of long quiet pauses cut from the narration while rendering this MP4. */
    trimmed?: number;
    /** D-245: a re-render to look for long pauses; `at` of the MP4 it re-checks. When none is found the
     * video keeps this `at`, so the YouTube copy is not replaced. */
    recheckOf?: string;
    /** D-245: the PAUSE_RECHECK_VERSION this MP4 was re-checked in. */
    rechecked?: number } | null;
  /** ADR-054: this lesson on the family's YouTube channel. */
  youtube?: DeckYouTube | null;
  /** D-162: a «Від автора» video about new lessons on the channel, not a lesson (never shown to the child). */
  digest?: { lessons: string[]; videos: string[]; title: string; intro: string; briefs: string[] };
  /** D-211: a vertical YouTube Short cut from this lesson, waiting for the parent's look before upload. */
  short?: DeckShort | null;
}
export interface DeckYouTube {
  /** "held": the quality check (D-150) found problems it could not fix itself; not uploaded. */
  state: "pending" | "ready" | "error" | "held";
  videoId?: string;
  /** `video.at` of the MP4 that was uploaded: a re-rendered video is uploaded again. */
  videoAt?: string;
  privacy?: "public" | "unlisted" | "private";
  playlistId?: string;
  playlistItemId?: string;
  /** The replaced upload, made private and taken out of the playlist once the new one is in. */
  previous?: { videoId?: string; playlistItemId?: string };
  failures?: number;
  error?: string;
  at?: string;
  /** D-150: the independent check of the video `videoAt` before upload. */
  quality?: DeckQuality;
  /** D-150: automatic narration fixes made after a failed check. */
  autoFixes?: number;
  /** The parent asked to upload anyway (button on the lesson): no check for this upload. */
  override?: boolean;
  /** D-228: our own subtitles of an adult course module (failed = the video stays, YouTube's own captions only). */
  captions?: "ready" | "failed";
}
export interface DeckQuality {
  videoAt: string;
  verdict: "publish" | "fix" | "hold";
  summary: string;
  scores: Record<string, number>;
  issues: { slide: number; severity: "critical" | "minor"; where?: "narration" | "screen" | "picture"; problem: string }[];
  /** D-265: this check saw the whole slide (boards, drawings, cards). Older ones did not, so some of their remarks are wrong. */
  screen?: true;
  reasons?: string[];
  model: string;
  at: string;
}
