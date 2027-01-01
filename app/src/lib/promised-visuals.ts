import { hasDrawing, type Sketch } from "./lesson-slide-plan";

/** D-267: «подивись на карту» without a map was the most frequent critical remark (345 of 1310). The words
 * and the picture are now written together, and this is checked before anyone is paid to read the lesson. */
interface PlannedSlide {
  visualType?: string; narration?: string; caption?: string; mustShow?: string[]; photoQuery?: string; imagePrompt?: string; places?: unknown[]; reading?: boolean; pictureOff?: boolean; figure?: string; cover?: boolean; outro?: boolean;
  visual?: { kind?: string; path?: string } | null;
  example?: { kind?: string } | null; board?: { note?: string; tex?: string }[]; sketch?: Sketch | null; diagram?: { items?: unknown[] } | null; quiz?: { options: string[] } | null;
}
const LOOK = "(?:подиви\\p{L}*|поглян\\p{L}*|глянь\\p{L}*|розглян\\p{L}*|бачиш|бачимо|бачите)";
const say = (what: string) => new RegExp(`(?<!\\p{L})${LOOK}(?!\\p{L})[^.:!?…]{0,25}?(?<!\\p{L})на\\s+(?:[\\p{L}’'-]+\\s+){0,2}(?:${what})(?!\\p{L})`, "iu");
const PHOTO_WORD = "фото|світлин\\p{L}*|фотографі\\p{L}*|знімк\\p{L}*";
/** «на цьому фото», «На фото видно…»: the same promise without «подивись». */
const THIS_PHOTO = new RegExp(`(?<!\\p{L})на\\s+(?:цьому|цій|цих)\\s+(?:справжн\\p{L}*\\s+|реальн\\p{L}*\\s+)?(?:${PHOTO_WORD})(?!\\p{L})`, "iu"), PHOTO_CAPTION = new RegExp(`^\\s*(?:на\\s+(?:\\p{L}+\\s+)?(?:${PHOTO_WORD})|(?:справжнє\\s+)?фото)(?!\\p{L})`, "iu");
const PHOTO = say(PHOTO_WORD), MAP = say("карт[уі]|мап[уі]"), TABLE = say("таблиц\\p{L}*"), SCHEME = say("схем\\p{L}*|малюн\\p{L}*|рисун\\p{L}*"), ANY = say("малюн\\p{L}*|картин\\p{L}*|рисун\\p{L}*|ілюстраці\\p{L}*|схем\\p{L}*|діаграм\\p{L}*|екран\\p{L}*|фото|карт[уі]");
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
    if ((PHOTO.test(said) || THIS_PHOTO.test(said) || PHOTO_CAPTION.test(slide.caption ?? "")) && (slide.visual?.path ? slide.visual.kind !== "photo" && slide.visual.kind !== "screen" : type !== "photo")) return one("Голос чи підпис посилається на фото, а справжнього фото на слайді немає.", "Постав visualType \"photo\" з точним photoQuery або не називай картинку фото.");
    if (TABLE.test(said) && !drawn && slide.visual?.kind !== "photo" && slide.visual?.kind !== "screen") return one("Голос говорить про таблицю, а її на слайді немає.", "Дай таблицю в example (kind \"text\", result — рядки з клітинками через « | »), а на уроці математики — рядками дошки (board).");
    // A notebook page with a formula is not a scheme: the picture the voice speaks about was lost on the way.
    if (SCHEME.test(said) && !!slide.board?.length && !picture && !slide.diagram?.items?.length && !hasDrawing(slide.sketch ?? undefined) && !slide.figure?.trim()) return one("Голос просить подивитися на схему чи рисунок, а на слайді лише запис на дошці.", "Дай у diagram схему або в sketch.figures рисунок, про який говорить голос, або скажи «подивись на запис».");
    if (ANY.test(said) && !drawn && !picture) return one("Голос просить подивитися, а на слайді немає нічого, крім слів.", "Дай слайду малюнок, схему чи рисунок саме того, про що говорить голос, або прибери ці слова.");
    return [];
  });
}

/** D-268: the author's order is exact before anything is drawn: every teaching slide shows something, and every
 * ordered picture says item by item what must be on it. Only for freshly written slides: older plans have no `mustShow`. */
export function pictureOrderFixes(slides: readonly unknown[]): { slide: number; problem: string; fix: string }[] {
  return slides.flatMap((raw, i) => {
    const slide = (raw ?? {}) as PlannedSlide, one = (problem: string, fix: string) => [{ slide: i + 1, problem, fix }];
    if (slide.reading || slide.cover || slide.outro || /\[\[уривок/u.test(slide.narration ?? "")) return [];
    const drawn = !!slide.diagram?.items?.length || hasDrawing(slide.sketch ?? undefined) || !!slide.board?.length || !!slide.figure?.trim() || (!!slide.example && slide.example.kind !== "none") || !!slide.quiz?.options.length;
    const type = slide.visualType ?? "none", picture = (type === "photo" && !!slide.photoQuery?.trim()) || (type === "illustration" && !!slide.imagePrompt?.trim());
    if (type === "map" || drawn && !picture) return [];
    if (!picture && (type === "none" || type === "diagram")) return one("На слайді немає нічого, крім слів: ілюстрацію не замовлено.", "Замов точний візуал саме цієї думки: фото предмета, карту, схему, таблицю, приклад, рисунок sketch.figures або ілюстрацію сцени.");
    if (picture && !/^own:/u.test(slide.photoQuery ?? "") && !slide.mustShow?.some(item => item.trim())) return one("Картинку замовлено, але не сказано, що саме на ній має бути видно (mustShow порожній).", "Назви в mustShow 1–4 предмети чи ознаки, які має показати картинка, і говори в голосі лише про них.");
    if (type === "illustration" && /\b(?:[Pp]ortrait|[Bb]ust) of (?:the )?(?:\p{Lu}|king|queen|hetman|pharaoh|emperor)/u.test(slide.imagePrompt ?? "")) return one("Портрет чи фото справжньої людини або речі замовлено малюнком ШІ.", "Постав visualType \"photo\" з точним photoQuery, а imagePrompt залиш як запасну сцену без портрета.");
    return [];
  });
}
