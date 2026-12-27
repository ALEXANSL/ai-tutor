import { z } from "zod";

/**
 * Every failure the center can report. The text for the parent comes from this table only, so a raw
 * Google answer, a token or somebody else's channel can't reach the screen.
 */
const ERRORS = {
  invalid_period: { http: 400, retryable: false, message: "Перевір дати: початок не пізніше за кінець, разом до 90 днів." },
  signed_out: { http: 401, retryable: false, message: "Увійди ще раз, щоб побачити статистику." },
  forbidden: { http: 403, retryable: false, message: "Ця сторінка доступна лише батькам." },
  policy_blocked: { http: 403, retryable: false, message: "Ця дія вимкнена правилами використання даних YouTube." },
  not_found: { http: 404, retryable: false, message: "Такого запису немає." },
  not_connected: { http: 409, retryable: false, message: "Аналітику цього каналу ще не підключено." },
  no_channel: { http: 409, retryable: false, message: "Спершу підключи сам канал у «Майстерні YouTube»." },
  needs_auth: { http: 409, retryable: false, message: "Google просить підключити аналітику ще раз." },
  missing_scope: { http: 409, retryable: false, message: "Google не дав дозволу читати статистику. Підключи аналітику ще раз і постав обидві позначки." },
  wrong_channel: { http: 409, retryable: false, message: "Дані належать іншому каналу, тому їх не показано." },
  version_conflict: { http: 409, retryable: false, message: "Цей запис уже змінили. Онови сторінку й повтори." },
  already_open: { http: 409, retryable: false, message: "Для цього відео вже є відкрите рішення. Спершу заверши або відхили його." },
  already_running: { http: 409, retryable: false, message: "Команда вже працює над цим каналом. Дочекайся плану." },
  wrong_step: { http: 409, retryable: false, message: "Зараз цей крок недоступний. Онови сторінку й перевір стан рішення." },
  unsafe_text: { http: 422, retryable: false, message: "Ця назва не пройшла перевірку публічного тексту." },
  too_large: { http: 413, retryable: false, message: "Файл завеликий." },
  invalid_data: { http: 422, retryable: false, message: "Дані мають незнайомий вигляд, тому їх не показано." },
  rate_limited: { http: 429, retryable: true, message: "Google просить трохи зачекати." },
  api_disabled: { http: 503, retryable: false, message: "У проєкті Google Cloud ще не ввімкнено YouTube Analytics API." },
  quota_exceeded: { http: 429, retryable: false, message: "Денний ліміт запитів до Google вичерпано. Спробуй завтра." },
  timeout: { http: 503, retryable: true, message: "Google не відповів вчасно." },
  source_unavailable: { http: 503, retryable: true, message: "Google тимчасово недоступний." },
  storage_unavailable: { http: 503, retryable: true, message: "База застосунку не відповіла. Спробуй ще раз трохи пізніше." },
  feature_off: { http: 503, retryable: false, message: "Цю можливість поки вимкнено." },
} as const satisfies Record<string, { http: number; retryable: boolean; message: string }>;

export type GrowthErrorCode = keyof typeof ERRORS;
export const errorCodeSchema = z.enum(Object.keys(ERRORS) as [GrowthErrorCode, ...GrowthErrorCode[]]);

export const errorSchema = z.strictObject({
  code: errorCodeSchema, message: z.string(), retryable: z.boolean(), requestId: z.uuid(),
  retryAfterSeconds: z.int().positive().max(86_400).optional(),
}).superRefine((e, ctx) => {
  const known = ERRORS[e.code];
  if (e.message !== known.message) ctx.addIssue({ code: "custom", path: ["message"], message: "message must be the safe text of its code" });
  if (e.retryable !== known.retryable) ctx.addIssue({ code: "custom", path: ["retryable"], message: "retryable does not match the code" });
});
export type GrowthError = z.infer<typeof errorSchema>;

export const growthError = (code: GrowthErrorCode, requestId: string, retryAfterSeconds?: number): GrowthError => ({
  code, message: ERRORS[code].message, retryable: ERRORS[code].retryable, requestId,
  ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
});
export const httpStatus = (code: GrowthErrorCode): number => ERRORS[code].http;
