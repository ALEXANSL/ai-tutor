import type { Metadata } from "next";
import Link from "next/link";
import { GrowthCenter } from "./GrowthCenter";
import { Note } from "@/components/youtube-growth/ui";
import { kindSchema, growthError, errorCodeSchema, lastFinishedDay } from "@/lib/youtube-growth/contracts";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { requireParentAccess } from "@/server/auth/guards";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { connectionView } from "@/server/youtube-growth/auth/connection";
import { PageTitle } from "../ui";

export const metadata: Metadata = { title: "Аналітика та розвиток" };

/** What Google's answer meant, in words from our own list: the address never carries a text to show. */
function consentNews(query: Record<string, string | string[] | undefined>) {
  const kind = kindSchema.safeParse(query.kind).data ?? null, error = query.analytics_error;
  if (query.analytics === "connected" && kind) return { ok: true, kind, text: "Аналітику підключено. Застосунок лише читає статистику цього каналу." };
  if (typeof error !== "string") return null;
  const code = errorCodeSchema.safeParse(error).data;
  const text = error === "denied" ? "Дозвіл у Google не надано." : error === "expired" ? "Час на вхід вийшов або вхід уже завершено." : error === "wrong_channel" ? "У вікні Google вибрано інший канал. Спробуй ще раз і вибери саме цей." : code ? growthError(code, crypto.randomUUID()).message : "Не вдалося підключити аналітику.";
  return { ok: false, kind, text: `${text} Нічого не збережено, попереднє підключення не змінилось.` };
}

export default async function YouTubeGrowthPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { familyId, via } = await requireParentAccess();
  const crumb = <p className="mb-2 text-sm"><Link href="/parent/youtube" className="font-bold text-p-primary">Майстерня YouTube</Link> / Аналітика та розвиток</p>;
  if (!GROWTH_FLAGS.ui) return <div className="mx-auto max-w-5xl">{crumb}<PageTitle>Аналітика та розвиток</PageTitle><Note title="Аналітику вимкнено">Функція ще не відкрита. Публікація уроків працює як завжди.</Note></div>;
  const [query, timeZone, kids, adult] = await Promise.all([searchParams, getFamilyTimezone(forFamily(familyId)),
    ...(["kids", "adult"] as const).map(kind => connectionView(familyId, kind, via === "account").catch(() => null))]) as [Awaited<typeof searchParams>, string, Awaited<ReturnType<typeof connectionView>> | null, Awaited<ReturnType<typeof connectionView>> | null];
  return <div className="mx-auto max-w-6xl">{crumb}<GrowthCenter connections={{ kids, adult }} lastDay={lastFinishedDay(new Date())} timeZone={timeZone} news={consentNews(query)} /></div>;
}
