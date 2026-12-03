import type { LessonSlidePlan } from "./lesson-slide-plan";
import type { DeckTeamState } from "./deck-team";
export interface DeckSlide {
  notes: string;
  narration: string;
  ready: boolean;
}
export interface NarratedDeck {
  title: string;
  subjectId: string;
  topicId?: string | null;
  driveId: string;
  generated?: { href: string; wishes: string; source?: string; standaloneCourse?: boolean; revisionNotes?: string; previousOutline?: string; layoutOnly?: boolean; layoutChecked?: true; plan?: LessonSlidePlan; pptxBucket?: "lesson-presentations"; pptxReady?: boolean; team?: DeckTeamState };
  slides: DeckSlide[];
  state: "processing" | "ready" | "error";
  published: boolean;
  revision: number;
  retry?: { failures: number; reason: string; at: string } | null;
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
  video?: { state: "pending" | "ready" | "error"; error?: string; bytes?: number; at?: string; runId?: string; rendered?: number } | null;
  /** ADR-054: this lesson on the family's YouTube channel. */
  youtube?: DeckYouTube | null;
}
export interface DeckYouTube {
  state: "pending" | "ready" | "error";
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
}
