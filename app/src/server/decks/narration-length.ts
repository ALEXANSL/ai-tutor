import "server-only";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { mp3Seconds } from "@/lib/mp3-duration";
import { signedAudioUrl } from "@/server/audiobooks/storage";
import { audioHash } from "@/server/audiobooks/text";

/** The length of every slide's narration, from its own MP3. No AI call, no paid service. */
export async function narrationSeconds(family: string, id: string, slides: readonly Pick<NarratedDeck["slides"][number], "narration">[]): Promise<number[]> {
  return Promise.all(slides.map(async slide => {
    const res = await fetch(await signedAudioUrl(family, id, audioHash(slide.narration)), { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`audio ${res.status}`);
    const length = mp3Seconds(new Uint8Array(await res.arrayBuffer()));
    if (!length) throw new Error("audio length unknown");
    return length;
  }));
}
