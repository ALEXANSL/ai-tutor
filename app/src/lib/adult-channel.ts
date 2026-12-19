/**
 * D-232 (Alex 2026-12-19): the public texts of the adult courses channel @AI-TUTOR-EDU. Pure, no AI:
 * the channel's About, its search keywords, each course playlist's description and each module's
 * video title. Never built from the parent's brief or the course plan's notes (D-171f): only the
 * course title and the module titles, which are public anyway.
 * Rules: honest story (a dad, not a certified teacher, no official curricula), not for kids,
 * modules «Модуль N.», the channel is spoken «Ей-Ай Тьютор Еду».
 */
import { FEEDBACK_EMAIL } from "./youtube-metadata";
import { publicTextProblem } from "./youtube-public-text";

export const KIDS_CHANNEL_URL = "https://www.youtube.com/@AI-TUTOR-UA";
export const ADULT_CHANNEL_URL = "https://www.youtube.com/@AI-TUTOR-EDU";
/**
 * D-232a (2026-12-19): the only channel the adult courses may go to. Google's account picker makes it
 * easy to pick the parent's personal channel; the app then dressed that channel as AI Tutor Edu.
 * Any other channel is refused at connect, and the app's own texts are taken back from it.
 */
export const ADULT_CHANNEL_ID = "UC93eNHWg3JODEtn1Y25D6eA";

/** Bump when the About, keywords or watermark change: the app sets them again on the next upload. */
export const ADULT_CHANNEL_SETUP_VERSION = 2;

/** YouTube allows at most 1000 characters in a channel description. */
export const ADULT_CHANNEL_ABOUT = [
  "AI Tutor Edu: короткі практичні курси українською про штучний інтелект і цифрову безпеку для дорослих. Без зайвих термінів, на реальних прикладах, які можна одразу повторити.",
  "Перший курс: ChatGPT з нуля для щоденних справ. Далі: Claude, Gemini, безпека в інтернеті, шахрайські схеми, безпечні покупки й оплати.",
  "Я тато, а не сертифікований викладач: спершу робив уроки для доньки, тепер ділюся тим, що сам щодня застосовую. Це не офіційна програма навчання й не матеріал компаній, які створюють ці сервіси. Штучний інтелект помиляється: важливе перевіряйте.",
  "Дивіться плейлист курсу по порядку, від «Модуль 1». У кожному відео субтитри, розділи й запити в описі, які можна скопіювати.",
  `Уроки для дітей: ${KIDS_CHANNEL_URL}`,
  `Питання й ідеї курсів: ${FEEDBACK_EMAIL}`,
].join("\n\n");

/**
 * D-232c (Alex 2026-12-19): the English About, set as the channel's «en» translation. YouTube shows it
 * to viewers whose YouTube language is English; Ukrainian viewers keep the Ukrainian About.
 */
export const ADULT_CHANNEL_ABOUT_EN = [
  "AI Tutor Edu: short practical courses on artificial intelligence and online safety for adults, in English and Ukrainian. No jargon, just real examples you can repeat right away.",
  "First course: ChatGPT from scratch for everyday tasks. Next: Claude, Gemini, online safety, scams, safe shopping and payments.",
  "I'm a dad, not a certified teacher: I started by making lessons for my daughter and now share what I use every day. This is not an official curriculum and not material from the companies behind these services. AI makes mistakes, so double-check what matters.",
  "Watch each course playlist in order, from Module 1. Every video has subtitles, chapters and copyable prompts in the description.",
  `Questions and course ideas: ${FEEDBACK_EMAIL}`,
].join("\n\n");

/** Short channel-wide search phrases (YouTube: comma-separated, ≤ 500 characters). */
export const ADULT_CHANNEL_KEYWORDS = [
  "штучний інтелект", "ChatGPT українською", "курс ChatGPT", "ChatGPT для початківців", "як користуватися ChatGPT",
  "ШІ для початківців", "нейромережі для початківців", "промпти українською", "запити до ChatGPT", "ШІ у повсякденному житті",
  "Claude", "Gemini", "цифрова безпека", "кібербезпека для початківців", "безпека в інтернеті", "шахрайство в інтернеті",
  "курси українською", "навчання для дорослих", "AI Tutor Edu",
];

/** The video title of a module: «Модуль N. …» plus the course's short name when it fits (search). */
export function moduleVideoTitle(title: string, course: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  const short = course.split(/[:—|]/u)[0]!.replace(/\s+/g, " ").trim();
  const withCourse = short && !clean.toLowerCase().includes(short.toLowerCase()) ? `${clean} | ${short}` : clean;
  return withCourse.length <= 100 && !publicTextProblem(withCourse, "title") ? withCourse : clean.slice(0, 100);
}

/** The course playlist's description: what it is, the modules in order, how to watch, the honest note. */
export function coursePlaylistAbout(course: string, modules: string[], en = false): string {
  const list = modules.map(m => m.replace(/\s+/g, " ").trim()).filter(m => m && !publicTextProblem(m, "title"))
    .map((m, i) => /^(Модуль|Module)\s+\d+\./iu.test(m) ? m : `${en ? "Module" : "Модуль"} ${i + 1}. ${m}`);
  if (en) return [
    `"${course}": a practical course for adults. Short modules with real examples you can repeat yourself.`,
    list.length ? `Modules in order:\n${list.join("\n")}` : "",
    "Watch in order, from Module 1. Every video has subtitles and chapters, and the description has the prompts from the video to copy.",
    "This course was made by a dad, not a certified teacher; it is not an official curriculum. AI answers can contain mistakes: check what matters.",
    `AI Tutor Edu channel: ${ADULT_CHANNEL_URL}`,
  ].filter(Boolean).join("\n\n").slice(0, 4900);
  const parts = [
    `«${course}»: практичний курс українською для дорослих. Короткі модулі з реальними прикладами, які можна повторити у себе.`,
    list.length ? `Модулі по порядку:\n${list.join("\n")}` : "",
    "Дивіться по порядку, від «Модуль 1». У кожному відео є субтитри й розділи, а в описі запити з відео, які можна скопіювати.",
    "Курс підготував тато, а не сертифікований викладач; це не офіційна програма навчання. Відповіді штучного інтелекту можуть містити помилки: важливе перевіряйте.",
    `Канал AI Tutor Edu: ${ADULT_CHANNEL_URL}`,
  ];
  const text = parts.filter(Boolean).join("\n\n");
  return text.length <= 4900 ? text : parts.filter((p, i) => p && i !== 1).join("\n\n");
}
