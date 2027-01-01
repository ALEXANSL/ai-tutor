import { hasDrawing, type Sketch } from "./lesson-slide-plan";

/** D-267: «подивись на карту» without a map was the most frequent critical remark (345 of 1310). The words
 * and the picture are now written together, and this is checked before anyone is paid to read the lesson. */
interface PlannedSlide {
  visualType?: string; narration?: string; photoQuery?: string; imagePrompt?: string; places?: unknown[]; reading?: boolean; pictureOff?: boolean; figure?: string; cover?: boolean; outro?: boolean;
  visual?: { kind?: string; path?: string } | null;
  example?: { kind?: string } | null; board?: { note?: string; tex?: string }[]; sketch?: Sketch | null; diagram?: { items?: unknown[] } | null; quiz?: { options: string[] } | null;
}
const LOOK = "(?:подиви\\p{L}*|поглян\\p{L}*|глянь\\p{L}*|розглян\\p{L}*|бачиш|бачимо|бачите)";
const say = (what: string) => new RegExp(`(?<!\\p{L})${LOOK}(?!\\p{L})[^.:!?…]{0,25}?(?<!\\p{L})на\\s+(?:[\\p{L}’'-]+\\s+){0,2}(?:${what})(?!\\p{L})`, "iu");
const PHOTO = say("фото|світлин\\p{L}*|фотографі\\p{L}*"), MAP = say("карт[уі]|мап[уі]"), TABLE = say("таблиц\\p{L}*"), ANY = say("малюн\\p{L}*|картин\\p{L}*|рисун\\p{L}*|ілюстраці\\p{L}*|схем\\p{L}*|діаграм\\p{L}*|екран\\p{L}*|фото|карт[уі]");
/** Words an image model would have to write: it cannot, in any language. */
const WRITTEN = /\b(?:letters?|words?|numbers?|digits?|numerals?|formulas?|equations?|inscriptions?|captions?|labels?|labell?ed|handwriting|handwritten|typography|subtitles?|that (?:says|reads))\b/iu;
const withoutNegatives = (prompt: string) => prompt.replace(/\b(?:no|not|without|never|free of|blank|empty|unreadable|illegible)\b[^.;]*/giu, "");
export const asksForWriting = (prompt: string | undefined) => WRITTEN.test(withoutNegatives(prompt ?? ""));

export function promisedVisualFixes(slides: readonly unknown[]): { slide: number; problem: string; fix: string }[] {
  return slides.flatMap((raw, i) => {
    const slide = (raw ?? {}) as PlannedSlide, said = slide.narration ?? "", one = (problem: string, fix: string) => [{ slide: i + 1, problem, fix }];
    if (slide.reading || slide.cover || slide.outro) return [];
    const drawn = !!slide.diagram?.items?.length || hasDrawing(slide.sketch ?? undefined) || !!slide.board?.length || !!slide.figure?.trim() || (!!slide.example && slide.example.kind !== "none") || !!slide.quiz?.options.length;
    const type = slide.visualType ?? "", ready = !!slide.visual?.path;
    const picture = ready || (!slide.pictureOff && (type === "map" || !!slide.photoQuery?.trim() && type === "photo" || !!slide.imagePrompt?.trim() && type !== "none"));
    if (!slide.visual && !slide.pictureOff) {
      if (type === "photo" && !slide.photoQuery?.trim()) return one("Замовлено фото, але не сказано, чого саме (photoQuery порожній).", "Напиши photoQuery: точні англійські назви предмета через « | », від найточнішої.");
      if (type === "illustration" && !slide.imagePrompt?.trim()) return one("Замовлено ілюстрацію, але imagePrompt порожній.", "Опиши в imagePrompt один головний предмет чи сцену цього слайда.");
      if (type === "map" && !slide.places?.length) return one("Замовлено карту без жодного місця.", "Заповни places місцями, які називає голос.");
      if ((type === "photo" || type === "illustration" || type === "diagram") && asksForWriting(slide.imagePrompt)) return one("Малюнок ШІ замовлено з літерами, числами чи підписами: вони вийдуть нечитабельними.", "Слова, числа й підписи покажи схемою, прикладом або рисунком, який малює програма, а в imagePrompt залиш предмет без написів.");
    }
    if (MAP.test(said) && type !== "map" && slide.visual?.kind !== "map" && slide.visual?.kind !== "photo") return one("Голос просить подивитися на карту, а карти на слайді немає.", "Постав visualType \"map\" з places або прибери слова про карту.");
    if (PHOTO.test(said) && (slide.visual?.path ? slide.visual.kind !== "photo" && slide.visual.kind !== "screen" : type !== "photo")) return one("Голос просить подивитися на фото, а справжнього фото на слайді немає.", "Постав visualType \"photo\" з точним photoQuery або не називай картинку фото.");
    if (TABLE.test(said) && !drawn && slide.visual?.kind !== "photo" && slide.visual?.kind !== "screen") return one("Голос говорить про таблицю, а її на слайді немає.", "Дай таблицю в example (kind \"text\", result — рядки з клітинками через « | »).");
    if (ANY.test(said) && !drawn && !picture) return one("Голос просить подивитися, а на слайді немає нічого, крім слів.", "Дай слайду малюнок, схему чи рисунок саме того, про що говорить голос, або прибери ці слова.");
    return [];
  });
}
