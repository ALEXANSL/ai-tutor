import type { StudioCourse } from "./course-studio";
import { destinations } from "./jarvis-controls";

export type ProjectTopic = "features" | "plan" | "published" | "courses" | "advanced";

export function projectTopic(words: string): ProjectTopic | undefined {
  const s = words.trim().toLocaleLowerCase("uk").replace(/\s+/gu, " ");
  if (/підготуй|напиши|хочу курс|що я казав|створи|запусти|опублікуй|завантажити|додай|відкрий|видали|в інтернеті|пошукай|https?:/u.test(s)) return;
  if (/що (?:вже |ми вже |у нас вже )?(?:зроблено|реалізовано|зробили|працює)(?: (?:в|у) (?:нас|додатку|застосунку))?[?!. ]*$|(?:що (?:вміє|може)|можливості|функції) (?:наш\p{L}* )?(?:додат|застосун|джарвіс|мі[ая])|які (?:є )?(?:функції|модулі) (?:в|у) (?:додатку|застосунку)/u.test(s)) return "features";

  // Only read-only questions about our courses. An unknown course or a change request
  // must reach the ordinary dialogue, where the user's draft is retained.
  const q = s.replace(/^(?:міа|мія|джарвіс),? /u, "").replace(/[?!.]+$/u, "").trim();
  const series = /(?:^|[^\p{L}])(?:chatgpt (?:middle|advanced)|мідл|едванс)(?=$|[^\p{L}])/u.test(q);
  const course = /(?:^|[^\p{L}])курс(?:и|ів|у|ом|ами|ах|і|а)?(?=$|[^\p{L}])/u.test(q);
  if ((!course && !series) || /курс (?:євро|валют|долара)|дитяч|для дітей/u.test(q)) return;
  if (/канал/u.test(q) && /статистик|перегляд|завантаження/u.test(q)) return;

  const ours = /наш\p{L}* (?:доросл\p{L}* )?курс|курс\p{L}*(?: для дорослих)? (?:наш\p{L}*|у нас|в нас)|(?:у|в) (?:нас|майстерні)|youtube|ют[ую]б/u.test(q) || series;
  const generalAdult = /^(?:які (?:є )?(?:дорослі курси|курси для дорослих)|чи є (?:дорослі курси|курси для дорослих)|скільки (?:вже )?(?:готових |активних |опублікованих )?дорослих курсів)(?: (?:зараз|готово|вже готово))?$/u.test(q)
    || /^(?:які плани на|коли) наступний (?:дорослий курс|курс для дорослих)$/u.test(q)
    || /^(?:який дорослий курс|які дорослі курси) (?:вже )?(?:опубліковано|викладено|вийшов|вийшли|завантажено)$/u.test(q);
  // In Mia's project cabinet these complete, unqualified status questions refer to its own catalogue.
  const cabinetStatus = /^(?:які курси (?:вже |уже |зараз )?(?:готові|опубліковані|опубліковано)|розкажи про наші (?:дорослі )?курси)$/u.test(q);
  if (!ours && !generalAdult && !cabinetStatus) return;

  const publicationQuestion =
    /^(?:який|які|скільки) (?:(?:наш\p{L}*|доросл\p{L}*) )*курс(?:и|ів)?(?: для дорослих)? (?:(?:вже|уже|зараз) )?(?:опубліковано|опубліковані|викладено|викладені|вийшов|вийшли|залито|завантажено)(?: (?:на youtube|на ют[ую]бі|у нас|в нас))*$/u.test(q)
    || /^чи (?:(?:вже|уже) )?(?:опублікували|опубліковано|викладено|залито|завантажено) (?:(?:наш\p{L}*|доросл\p{L}*) )*курс(?:и|ів)?(?: для дорослих)?(?: (?:на youtube|на ют[ую]бі|у нас|в нас))*$/u.test(q)
    || /^чи (?:(?:наш\p{L}*|доросл\p{L}*) )*курс(?:и|ів)?(?: для дорослих)? (?:(?:вже|уже) )?(?:опубліковано|опубліковані|викладено|вийшов|вийшли|залито|завантажено)(?: (?:на youtube|на ют[ую]бі|у нас|в нас))*$/u.test(q);
  if (publicationQuestion) return "published";
  if ((series || /наступн|запланован|план[иу]? (?:на|для|щодо)/u.test(q)) &&
      /^(?:які плани|що заплановано|коли (?:наступн|вийде|почнеться)|чи (?:вже )?запланован|що (?:з|із) (?:наш\p{L}* )?(?:курс\p{L}* )?(?:chatgpt|мідл|едванс))/u.test(q)) {
    return /advanced|едванс/u.test(q) ? "advanced" : "plan";
  }
  if (/^розкажи про наші (?:дорослі )?курси$/u.test(q)) return "courses";
  if (/^(?:які|скільки|чи є) (?:(?:є|вже|зараз|в нас|у нас|наш\p{L}*|доросл\p{L}*|готов\p{L}*|активн\p{L}*) )*курс(?:и|ів)(?: для дорослих)?(?: (?:у нас|в нас|у майстерні|в майстерні|зараз|є|вже готові|вже готово|готові|готово|активні))*$/u.test(q)) return "courses";
}

// Source: docs/courses/skill-courses.md (D-263); Advanced criteria: docs/chatgpt-middle/README.md.
// This describes approved plans, never publication or deployment status.
export function projectBrief(topic: ProjectTopic) {
  if (topic === "features") return "Я можу відкрити розділ, знайти рішення у спільній пам’яті, перевірити курси й озвучити статистику каналів. У меню є " +
    destinations.map(item => item.label).join(", ") + ". Це огляд можливостей, без перевірки доступності сервісів.";
  if (topic === "advanced") return "Для ChatGPT Advanced у плані серії поки є критерії вступу. Дату виходу не підтверджено.";
  if (topic === "plan") return "Наступний затверджений практичний курс — «Власний сайт за вечір»: 5 модулів по 20–28 хвилин, одна навичка — створити й опублікувати власний сайт. ChatGPT Middle відкладено. Ще чотири вузькі курси запропоновано, але рішення про кожен — окреме. Це план, а не підтвердження публікації.";
}

/** Course names/counts are family data; use only a generic cue with an external TTS provider. */
export function projectVoiceCue(topic: ProjectTopic | undefined) {
  return topic === "published" || topic === "courses" ? "Відомості про курси показую на екрані." : undefined;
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
