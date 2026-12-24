import "server-only";
import type { GrowthErrorCode } from "@/lib/youtube-growth/contracts";
import { GrowthAuthError } from "../auth/google";

const API = "https://youtubeanalytics.googleapis.com/v2/reports";
const REQUEST_TIMEOUT_MS = 10_000;
/** The one automatic retry. Google asking for a longer wait leaves it to the parent. */
const MAX_RETRY_WAIT_MS = 2_000, RETRY_WAIT_MS = 500;

export interface QueryInput { channelId: string; startDate: string; endDate: string; metrics: string[]; dimensions?: string; filters?: string; sort?: string; maxResults?: number }
export interface QueryResult { headers: string[]; rows: (string | number | null)[][] }
export interface QueryOptions { fetchImpl?: typeof fetch; signal?: AbortSignal; wait?: (ms: number) => Promise<void> }

interface GoogleError { errors?: { reason?: string }[]; details?: { reason?: string }[]; status?: string }

/** Google's own reason codes only. Its message is never kept: it can quote a project or a channel. */
export function errorCode(status: number, error: GoogleError | undefined): GrowthErrorCode {
  const reasons = [...(error?.errors ?? []), ...(error?.details ?? [])].map(e => e.reason ?? "").join(" ");
  if (status === 401) return "needs_auth";
  if (/quotaExceeded|dailyLimitExceeded/i.test(reasons)) return "quota_exceeded";
  if (status === 429 || /rateLimitExceeded/i.test(reasons)) return "rate_limited";
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(reasons)) return "api_disabled";
  if (/insufficientPermissions|SCOPE_INSUFFICIENT/i.test(reasons)) return "missing_scope";
  if (status === 403) return "wrong_channel";
  return status >= 500 ? "source_unavailable" : "invalid_data";
}

const retryAfterMs = (res: Response) => {
  const seconds = Number(res.headers.get("retry-after") ?? NaN);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
};
const sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

export async function queryReport(accessToken: string, input: QueryInput, { fetchImpl = fetch, signal, wait = sleep }: QueryOptions = {}): Promise<QueryResult> {
  const url = `${API}?${new URLSearchParams({
    // The verified id rather than MINE: Google itself then refuses a key of another channel.
    ids: `channel==${input.channelId}`, startDate: input.startDate, endDate: input.endDate, metrics: input.metrics.join(","),
    ...(input.dimensions ? { dimensions: input.dimensions } : {}), ...(input.filters ? { filters: input.filters } : {}),
    ...(input.sort ? { sort: input.sort } : {}), ...(input.maxResults ? { maxResults: String(input.maxResults) } : {}),
  })}`;
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      res = await fetchImpl(url, { headers: { authorization: `Bearer ${accessToken}` }, cache: "no-store", signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    } catch (e) {
      throw new GrowthAuthError(["TimeoutError", "AbortError"].includes((e as Error).name) ? "timeout" : "source_unavailable");
    }
    const json = await res.json().catch(() => null) as { columnHeaders?: { name?: unknown }[]; rows?: unknown; error?: GoogleError } | null;
    if (res.ok) return readTable(json);
    const code = errorCode(res.status, json?.error), asked = retryAfterMs(res);
    const pause = asked ?? RETRY_WAIT_MS;
    if (attempt === 0 && (code === "rate_limited" || code === "source_unavailable") && pause <= MAX_RETRY_WAIT_MS && !signal?.aborted) { await wait(pause); continue; }
    throw new GrowthAuthError(code, asked ? Math.min(86_400, Math.ceil(asked / 1000)) : undefined);
  }
}

function readTable(json: { columnHeaders?: { name?: unknown }[]; rows?: unknown } | null): QueryResult {
  const headers = json?.columnHeaders?.map(h => h.name);
  if (!headers?.length || !headers.every(h => typeof h === "string")) throw new GrowthAuthError("invalid_data");
  // Google leaves `rows` out when there is nothing to report.
  const rows = json?.rows ?? [];
  if (!Array.isArray(rows) || !rows.every(r => Array.isArray(r) && r.length === headers.length && r.every(v => v === null || typeof v === "string" || typeof v === "number")))
    throw new GrowthAuthError("invalid_data");
  return { headers: headers as string[], rows: rows as QueryResult["rows"] };
}
