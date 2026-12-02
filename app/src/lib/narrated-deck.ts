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
  generated?: { href: string; wishes: string; plan?: LessonSlidePlan; pptxBucket?: "lesson-presentations"; pptxReady?: boolean; team?: DeckTeamState };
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
  /** Server-rendered MP4 (ADR-049): queued automatically once every slide is narrated. */
  video?: { state: "pending" | "ready" | "error"; error?: string; bytes?: number; at?: string } | null;
}
