/**
 * D-164 (marketer's tip, Alex 2026-12-06): «Почни тут» — a shelf on the channel home with the
 * lessons a new visitor should see first. Pure, unit-tested: the best-reviewed lessons on the
 * channel (independent quality check, D-150), one per subject first so the shelf shows the
 * channel's range, newer first among equals.
 */
export const START_HERE_PLAYLIST = "Почни тут: найкращі уроки";
export const START_HERE_SIZE = 5;

export interface StartHereCandidate { videoId: string; subject: string; scores: Record<string, number>; at: string }

export function startHereVideos(candidates: StartHereCandidate[], size = START_HERE_SIZE): string[] {
  const mean = (s: Record<string, number>) => { const v = Object.values(s).filter(n => Number.isFinite(n)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
  const ranked = [...new Map(candidates.filter(c => mean(c.scores) > 0).map(c => [c.videoId, c])).values()]
    .sort((a, b) => mean(b.scores) - mean(a.scores) || b.at.localeCompare(a.at));
  const picked: StartHereCandidate[] = [];
  for (const c of ranked) if (picked.length < size && !picked.some(p => p.subject === c.subject)) picked.push(c);
  for (const c of ranked) if (picked.length < size && !picked.includes(c)) picked.push(c);
  return picked.map(c => c.videoId);
}

export function startHereDescription(familyStory: string) {
  return [
    "З цих уроків варто почати знайомство з каналом: по одному найкращому уроку з різних предметів.",
    "Кожен урок — яскрава презентація з озвученням, справжніми фото й картами та простими поясненнями.",
    familyStory,
  ].join("\n\n");
}
