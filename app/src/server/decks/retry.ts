import { AiNotConfiguredError, BudgetBlockedError, ProviderError } from "@/server/ai/types";
import { DriveError } from "@/server/drive/google";

/** D-268: after this many requests of one step cut off by time the lesson stops: each of them may have been charged. */
export const TIMEOUTS_MAX = 8;
export const NO_ANSWER = "ШІ-сервіс багато разів поспіль не встиг відповісти, тому підготовку зупинено, щоб не витрачати гроші. Усе готове збережено. Натисни «Продовжити», коли захочеш спробувати ще раз.";

const providerTimedOut = (error: unknown) =>
  error instanceof ProviderError && (error.code === "timeout" || error.status === 504);

// The router rethrows the reserve's failure but preserves the primary error.
// A failed step with either provider cut off by time counts once, even if the
// other failure was quota/network/configuration. Storage timeouts do not count.
export const timedOut = (error: unknown) =>
  providerTimedOut(error) || (error instanceof Error && "primaryError" in error && providerTimedOut(error.primaryError));

/** `timeouts`: how many of the earlier `failures` were cut off by time. Waiting for money or a key costs nothing and does not count. */
export function deckRetry(error: unknown, failures: number, timeouts = 0): { seconds: number; reason: string; stop?: true } | null {
  const message = error instanceof Error ? error.message : "";
  const delay = Math.min(1800, 30 * 2 ** Math.min(failures, 6));
  // D-268: a request cut off by time may still be charged, so one that never fits is asked ever more rarely.
  const slow = timedOut(error);
  if (slow && timeouts + 1 >= TIMEOUTS_MAX) return { seconds: 0, reason: NO_ANSWER, stop: true };
  if (slow && timeouts >= 6) return { seconds: 6 * 3600, reason: "ШІ-сервіс кілька разів не встиг відповісти. Наступна спроба за кілька годин." };
  if (error instanceof ProviderError && error.code === "quota") {
    // 2026-12-09: name the provider whose money ran out, so the parent knows which account to top up.
    return { seconds: 3600, reason: quotaReason(error.provider) };
  }
  if (error instanceof BudgetBlockedError) return { seconds: 3600, reason: "Досягнуто ліміту бюджету ШІ. Система повторно перевірить ліміт." };
  if (error instanceof AiNotConfiguredError || (error instanceof ProviderError && [401, 403].includes(error.status ?? 0))) {
    return { seconds: 3600, reason: "Перевір налаштування доступу до ШІ. Система перевірить їх повторно." };
  }
  if (error instanceof ProviderError && (error.retryable || error.status === 429 || (error.status ?? 0) >= 500)) {
    return { seconds: delay, reason: "ШІ-сервіс тимчасово не завершив запит." };
  }
  if ((error instanceof DriveError && (error.code === "network" || error.status === 429 || (error.status ?? 0) >= 500)) ||
    /fetch failed|network|timed?\s*out|timeout|\((429|5\d\d)\)|Не вдалося (перевірити збережений|підготувати приватне|прочитати збережені|зберегти слайди)|Презентацію вже оновлено/i.test(message) ||
    error instanceof Error && ["TimeoutError","AbortError"].includes(error.name)) {
    return { seconds: delay, reason: "Тимчасовий збій зв’язку або сховища." };
  }
  return null;
}

export function legacyDeckRetry(message: string) {
  // The old voice helper collapsed budget, transient and configuration failures
  // into a single message. Re-enter once under the typed retry policy.
  return message === "Не вдалося озвучити слайд. Перевір голосовий сервіс і бюджет." ||
    message === "Не вдалося перевірити збережений аудіофрагмент." ||
    /(?:openai|anthropic|gemini).*(?:network|timeout|request did not complete|response incomplete|error (429|5\d\d))/i.test(message) ||
    !!deckRetry(new Error(message), 0);
}

/** Layout stops of older versions: the layout no longer stops a deck (2026-12-14), so such decks resume by themselves. */
export const legacyDeckLayoutError = (message: string) => /^Слайд \d+: (текстове поле завелике\.|після адаптації макета не вміщується)/u.test(message);

const QUOTA_PLACES: Record<string, string> = {
  openai: "OpenAI: закінчились кошти на рахунку API (platform.openai.com → Settings → Billing). Поповни баланс або підніми ліміт",
  elevenlabs: "ElevenLabs: закінчились символи цього місяця (elevenlabs.io → Subscription). Докупи символи або дочекайся оновлення ліміту",
  anthropic: "Claude (Anthropic): закінчились кредити або вичерпано місячну межу витрат (platform.claude.com → Settings → Billing і Limits). Поповни баланс або підніми межу",
  gemini: "Gemini: немає коштів або не підключена оплата (aistudio.google.com → Billing). Поповни рахунок",
};

export function quotaReason(provider: string) {
  return `${QUOTA_PLACES[provider] ?? `${provider}: закінчився ліміт або кошти на рахунку. Поповни рахунок`}, і система продовжить сама.`;
}

