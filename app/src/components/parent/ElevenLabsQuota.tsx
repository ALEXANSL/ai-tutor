import { ELEVENLABS_LESSON_CHARS, ELEVENLABS_LOW_CHARS, elevenLabsQuota } from "@/server/ai/providers/elevenlabs";

const thousands = (n: number) => `${Math.round(n / 1000)} тис.`;

/** D-148: how much ElevenLabs voice is left this month, with a warning before it runs out. */
export async function ElevenLabsQuota({ compact = false }: { compact?: boolean }) {
  const quota = await elevenLabsQuota();
  if (!quota) return compact ? null : <p className="text-sm text-p-muted">Залишок символів ElevenLabs зараз не вдалося прочитати.</p>;
  const lessons = Math.floor(quota.left / ELEVENLABS_LESSON_CHARS);
  const reset = quota.resetsAt ? new Date(quota.resetsAt).toLocaleDateString("uk-UA", { day: "numeric", month: "long" }) : null;
  const low = quota.left < ELEVENLABS_LOW_CHARS;
  if (compact && !low) return null;
  return <p role={low ? "alert" : "status"} className={`text-sm ${low ? "font-bold text-p-danger" : ""}`}>
    Голос ElevenLabs: залишилось {thousands(quota.left)} із {thousands(quota.limit)} символів цього місяця (≈ {lessons} {lessons === 1 ? "урок" : lessons >= 2 && lessons <= 4 ? "уроки" : "уроків"}){reset ? `, оновиться ${reset}` : ""}.
    {low ? " Коли символів не вистачить на урок, його озвучить запасний голос OpenAI, а на сторінці уроку з’явиться попередження і кнопка переозвучити голосом ElevenLabs після поповнення." : ""}
  </p>;
}
