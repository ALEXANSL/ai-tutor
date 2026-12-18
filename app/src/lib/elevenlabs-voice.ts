export type ElevenLabsVoice = { id: string; name: string; gender: string; language: string; description: string; previewUrl: string; own?: boolean };

export function voiceLabel(v: Pick<ElevenLabsVoice, "name" | "gender" | "language" | "own">) {
  const gender = v.gender === "female" ? "жіночий" : v.gender === "male" ? "чоловічий" : "";
  const lang = v.language === "uk" ? "українська" : v.language ? v.language : "";
  // A voice cloned or designed in the parent's own ElevenLabs account (category cloned/generated).
  const own = v.own ? "власний голос" : "";
  return [v.name, [own, gender, lang].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
}
