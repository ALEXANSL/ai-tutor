import Link from "next/link";
import { AutoCover } from "@/components/brand/AutoCover";
import { subjectBrand } from "@/lib/subject-brand";
import { VideoLessonButton } from "./VideoLessonButton";

/**
 * D-188 (Alex 2026-12-12): the child's subject page shows lessons as cards in the style of the
 * subject tiles on the home page — a picture (the lesson's own presentation picture, or the
 * subject colour with its icon), the title, one big main button and every other format once,
 * as a small chip. Nothing is folded away and no format appears twice.
 */
export type LessonFormat =
  | { kind: "deck"; href: string; label?: string }
  | { kind: "text"; href: string }
  | { kind: "audio"; href: string; reading: boolean }
  | { kind: "extended"; href: string; title: string }
  | { kind: "video"; topicId: string; videoId?: string; title: string };

const MAIN = "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-3 text-sm leading-tight text-center font-bold text-white shadow-sm transition-transform active:scale-[.98]";
const CHIP = "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border-2 border-line bg-surface px-3 text-xs font-bold transition-transform active:scale-[.97]";

const MAIN_LABEL: Record<LessonFormat["kind"], string> = {
  deck: "▶ Дивитися презентацію",
  text: "📖 Відкрити урок",
  audio: "🎧 Слухати",
  extended: "📖 Відкрити урок",
  video: "▶ Дивитися відео",
};

function chipLabel(format: LessonFormat, hasDeck: boolean): string {
  switch (format.kind) {
    case "deck": return format.label ? `🔊 ${format.label}` : "🔊 Презентація";
    case "text": return hasDeck ? "📖 Читати текст" : "📖 Урок";
    case "audio": return format.reading ? "🎧 Слухати твір" : "🎧 Аудіоурок";
    case "extended": return `📚 Розширений: ${format.title}`;
    case "video": return "🎬 Відео";
  }
}

/** What the picture corner says: the formats this lesson has, as icons. */
const BADGE: Partial<Record<LessonFormat["kind"], string>> = { deck: "🔊", video: "🎬", audio: "🎧" };

export function LessonCard({ title, subjectName, cover, note, formats }: {
  title: string;
  subjectName: string;
  /** Signed link to the lesson's presentation picture, when there is one. */
  cover?: string | null;
  /** A short grey line under the title (e.g. textbook pages). */
  note?: string | null;
  /** The first one is the main action. */
  formats: LessonFormat[];
}) {
  const { color } = subjectBrand(subjectName);
  const [main, ...rest] = formats;
  if (!main) return null;
  const hasDeck = formats.some(format => format.kind === "deck");
  const badges = [...new Set(formats.flatMap(format => BADGE[format.kind] ?? []))];
  const tint = { borderColor: `color-mix(in srgb, ${color} 45%, var(--border))` };
  // A colour cover stays low on a phone, so the list does not become a wall of colour.
  const frame = `relative block w-full overflow-hidden ${cover ? "aspect-[16/9]" : "h-28 sm:h-auto sm:aspect-[16/9]"}`;
  const picture = (
    <>
      {cover
        // eslint-disable-next-line @next/next/no-img-element -- signed storage link, not a static asset
        ? <img src={cover} alt="" loading="lazy" className="h-full w-full object-cover" />
        : <AutoCover subjectName={subjectName} />}
      {badges.length > 0 && <span aria-hidden className="absolute top-2.5 left-2.5 flex gap-1 rounded-full bg-white/90 px-2.5 py-1 text-base shadow-sm">{badges.join(" ")}</span>}
    </>
  );
  return (
    <article data-lesson-card className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-3xl border-2 border-b-[6px] bg-surface shadow-sm" style={{ ...tint, borderBottomColor: color }}>
      {main.kind === "video"
        ? <div className={frame}>{picture}</div>
        : <Link href={main.href} tabIndex={-1} aria-hidden className={frame}>{picture}</Link>}
      <div className="flex flex-1 flex-col gap-2.5 p-3.5">
        <div>
          <h3 className="line-clamp-3 text-[17px] leading-snug font-extrabold" title={title}>{title}</h3>
          {note && <p className="mt-1 text-sm text-muted">{note}</p>}
        </div>
        <div className="mt-auto flex flex-col gap-2">
          {main.kind === "video"
            ? <VideoLessonButton topicId={main.topicId} videoId={main.videoId} title={main.title} label={MAIN_LABEL.video} className={`${MAIN} bg-primary`} />
            : <Link href={main.href} className={MAIN} style={{ background: color }}>{MAIN_LABEL[main.kind]}</Link>}
          {rest.length > 0 && (
            <div className="flex flex-wrap gap-2" aria-label="Інші формати уроку" role="group">
              {rest.map((format, index) => format.kind === "video"
                ? <VideoLessonButton key={`video-${index}`} topicId={format.topicId} videoId={format.videoId} title={format.title} label={chipLabel(format, hasDeck)} className={CHIP} />
                : <Link key={`${format.kind}-${index}`} href={format.href} className={CHIP} style={tint}><span className="truncate">{chipLabel(format, hasDeck)}</span></Link>)}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
