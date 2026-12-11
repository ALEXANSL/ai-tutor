import { BudgetBlockedError, ProviderError } from "@/server/ai/types";
import { quotaReason } from "@/server/decks/retry";

const PROVIDER_NAMES: Record<string, string> = { openai: "OpenAI", anthropic: "Claude (Anthropic)", gemini: "Gemini", elevenlabs: "ElevenLabs" };

/** Errors the router saw on the way: the reserve provider's error carries the main one (`primaryError`). */
function chain(e: unknown): unknown[] {
  const primary = e instanceof Error ? (e as Error & { primaryError?: unknown }).primaryError : undefined;
  return primary ? [primary, e] : [e];
}

/**
 * Plain Ukrainian text for a failed scenario step (2026-12-11: «ШІ не відповів вчасно» was shown when the
 * OpenAI account had simply run out of money, so Alex could not tell what to do).
 */
export function scenarioErrorText(e: unknown, retryHint = false): string {
  const errors = chain(e);
  const quota = errors.filter((x): x is ProviderError => x instanceof ProviderError && x.code === "quota");
  if (quota.length) {
    const places = [...new Set(quota.map(x => x.provider))].map(quotaReason).map(t => t.replace(/, і система продовжить сама\.$/, ""));
    return `Закінчились гроші на рахунку ШІ. ${places.join(". ")}. Після поповнення запусти ще раз.`;
  }
  const text = e instanceof Error ? e.message : "";
  if (e instanceof BudgetBlockedError || /budget|бюджет/i.test(text)) {
    return retryHint ? "Бюджет ШІ на цей місяць вичерпано. Збільш його в «Бюджет і моделі»." : "Бюджет ШІ на цей місяць вичерпано.";
  }
  if (text && /[а-яіїєґ]/i.test(text)) return text;
  const again = retryHint ? " Спробуй ще раз — гроші за невдалу спробу не списуються двічі." : " Можна запустити ще раз.";
  const last = errors[errors.length - 1];
  if (last instanceof ProviderError) {
    const who = PROVIDER_NAMES[last.provider] ?? last.provider;
    if (last.code === "timeout") return `${who} не відповів вчасно.${again}`;
    if (last.status === 401 || last.status === 403) return `${who}: ключ доступу не працює. Перевір ключ у налаштуваннях Vercel.`;
    return `${who} тимчасово не виконав запит${last.status ? ` (код ${last.status})` : ""}.${again}`;
  }
  return `ШІ не відповів вчасно.${again}`;
}
