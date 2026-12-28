import type { StudioCourse } from "./course-studio";
import { destinations } from "./jarvis-controls";

export type ProjectTopic = "features" | "plan" | "published" | "courses" | "advanced";

export function projectTopic(words: string): ProjectTopic | undefined {
  const s = words.toLowerCase();
  if (/підготуй|напиши|хочу курс|що я казав|створи|запусти|опублікуй|завантажити|додай|відкрий|видали|в інтернеті|пошукай|https?:/u.test(s)) return;
  if (/що (?:вже |ми вже |у нас вже )?(?:зроблено|реалізовано|зробили|працює)(?: (?:в|у) (?:нас|додатку|застосунку))?[?!. ]*$|(?:що (?:вміє|може)|можливості|функції) (?:наш\p{L}* )?(?:додат|застосун|джарвіс|мі[ая])|які (?:є )?(?:функції|модулі) (?:в|у) (?:додатку|застосунку)/u.test(s)) return "features";
  if (!/курс(?!ор)|мідл|middle|advanced/u.test(s) || /курс (?:євро|валют|долара)|дитяч|для дітей/u.test(s)) return;
  if (/канал/u.test(s) && /статистик|перегляд|завантаження/u.test(s)) return;
  if (/опублік|викладен|вже вийш|залит|завантажен/u.test(s)) return "published";
  if (/advanced|едванс/u.test(s)) return "advanced";
  if (/middle|мідл|наступн|запланован|план[иу]? (?:на|для|щодо)/u.test(s) && !/долар|валют|біткоїн|обмін|євро/u.test(s)) return "plan";
  if (/доросл|наші курси|курси ми|у нас курс/u.test(s)) return "courses";
}

// Source: docs/chatgpt-middle/README.md. This describes the curriculum, never deployment status.
export function projectBrief(topic: ProjectTopic) {
  if (topic === "features") return "Я можу відкрити розділ, знайти рішення у спільній пам’яті, перевірити курси й озвучити статистику каналів. У меню є " +
    destinations.map(item => item.label).join(", ") + ". Це огляд можливостей, без перевірки доступності сервісів.";
  if (topic === "advanced") return "Для ChatGPT Advanced у плані серії поки є критерії вступу. Дату виходу не підтверджено.";
  if (topic === "plan") return "За планом серії після початкового курсу з 18 модулів іде ChatGPT Middle «Від діалогу до перевіреного рішення». Це 12 модулів по 8–12 хвилин із практикою. Мета — навчитися обґрунтовувати рішення за неповних даних і переглядати їх після уточнень.";
}

type Summary = Pick<StudioCourse, "audience" | "title" | "language" | "moduleCounts" | "status" | "archived">;
export function courseSummary(courses: Summary[], published: boolean) {
  const adult = courses.filter(c => c.audience === "adult" && (published ? c.moduleCounts?.youtubeUploads : !c.archived));
  if (!adult.length) return published ? "У Майстерні немає підтверджених записів про завантаження модулів дорослих курсів. Публікацію не підтверджено."
    : "У Майстерні не знайшла активних дорослих курсів.";
  const lines = adult.slice(0, 3).map(c => {
    const counts = c.moduleCounts;
    const status = published ? "завантажено на YouTube " + counts!.youtubeUploads + " з " + counts!.total
      : c.status.label + (counts ? ", готових модулів " + counts.ready + " з " + counts.total : "");
    return "«" + c.title.slice(0, 100) + "» (" + c.language + ") — " + status + ".";
  });
  return "За записами Майстерні. " + lines.join(" ") +
    (adult.length > 3 ? " Решта — у списку курсів." : "") +
    (published ? " Чи відкрито відео для всіх зараз, не перевірено." : "");
}
