/** D-266: the heading promised «шість частин», the author gave six, the code kept five and drew them
 * without a word: up to 135 slides of the ready library show fewer cards than the author gave. */
export const DIAGRAM_MAX = { compare: 2, steps: 6, cards: 6, bars: 12, scale: 8 } as const;

const WORDS: Record<string, number> = { два: 2, дві: 2, три: 3, чотири: 4, "п'ять": 5, шість: 6, сім: 7, вісім: 8, "дев'ять": 9, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const THINGS = "карт(?:ки|ок)|крок(?:и|ів)|частин(?:и)?|пункт(?:и|ів)|порад(?:и)?|правил(?:а)?|складник(?:и|ів)|причин(?:и)?|cards?|steps?|parts?|tips?|rules?|points?|reasons?";
const COUNTED = new RegExp(`(?<![\\p{L}\\d.,/])(\\d|${Object.keys(WORDS).join("|")})\\s+(?:\\p{L}+\\s+)?(?:${THINGS})(?!\\p{L})`, "giu");

interface Counted { heading?: string; takeaway?: string; visualType?: string; diagram?: { layout: string; items: { title?: string }[] } | null }
/** Cards or steps whose number is not the one the slide itself promises, or more of them than a slide holds. */
export function countedPartsFixes(slides: readonly unknown[]): { slide: number; problem: string; fix: string }[] {
  return slides.flatMap((raw, i) => {
    const slide = (raw ?? {}) as Counted, layout = slide.diagram?.layout;
    if (slide.visualType !== "diagram" || (layout !== "cards" && layout !== "steps")) return [];
    const shown = slide.diagram!.items.filter(item => item.title?.trim()).length;
    if (shown < 2) return [];
    if (shown > DIAGRAM_MAX[layout]) return [{ slide: i + 1, problem: `На схемі ${shown} карток, а на слайд уміщується до ${DIAGRAM_MAX[layout]}: зайві зникнуть з екрана.`, fix: `Об'єднай близькі картки до ${DIAGRAM_MAX[layout]} або розділи список на два слайди, і назви ту саму кількість у заголовку й голосі.` }];
    // Only the heading and the main thought: the voice may well speak of «два кроки» inside one card. «Два правила
    // і одне вміння» on three cards is fine, so small numbers count in the heading only, and from three on.
    const said = [slide.heading, slide.takeaway].flatMap((text, field) => [...(text ?? "").replace(/[’ʼ`]/gu, "'").matchAll(COUNTED)].map(m => WORDS[m[1]!.toLowerCase()] ?? Number(m[1])).filter(n => n >= 3 + field));
    return said.length && !said.includes(shown) ? [{ slide: i + 1, problem: `Слайд обіцяє ${said[0]}, а на схемі ${shown}.`, fix: `Покажи на схемі рівно стільки карток, скільки названо, або зміни число в заголовку, головній думці й голосі на ${shown}.` }] : [];
  });
}
