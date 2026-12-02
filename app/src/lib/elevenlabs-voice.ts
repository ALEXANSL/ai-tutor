export type ElevenLabsVoice = { id: string; name: string; gender: string; language: string; description: string; previewUrl: string };

export function voiceLabel(v: Pick<ElevenLabsVoice, "name" | "gender" | "language">) {
  const gender = v.gender === "female" ? "жіночий" : v.gender === "male" ? "чоловічий" : "";
  const lang = v.language === "uk" ? "українська" : v.language ? v.language : "";
  return [v.name, [gender, lang].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
}
