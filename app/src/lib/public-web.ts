export type WebRequest = { query: string; page?: string };
export type WebResult = { reply: string; sources: string[]; checkedAt?: string };
export const unavailable = "Не вдалося підтвердити відповідь у відкритих джерелах.";
export const unsafeQuery = "Сформулюй короткий публічний запит без особистих даних, кодів чи приватних посилань.";

// Only pass public HTTPS references to the provider. Never fetch user URLs on our server.
export function publicPage(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.port || url.username || url.password || url.search || url.hash ||
        !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) ||
        /\.(?:local|internal|localhost|lan|home|test|invalid|arpa)$/i.test(url.hostname)) return;
    return url.href;
  } catch { return; }
}

export function publicRequest(words: string): WebRequest | undefined {
  const query = words.trim().replace(/\s+/gu, " ");
  if (!query || query.length > 360 || /@|(?:\d[\s()+.-]*){9}|парол|токен|секрет|мій ключ|адрес[ау] проживання|координат[иі]|мій акаунт|моєї дитини|мого сина|моєї доньки|[a-z\d_-]{36,}/iu.test(query)) return;
  if (/\b(?:file|data|javascript|ftp):|\bwww\.|\b(?:localhost|127\.0\.0\.1)\b|\d{1,3}\.\d{4,}\s*[,;]\s*\d{1,3}\.\d{4,}/iu.test(query)) return;
  const links = query.match(/\S*:\/\/\S+/gu) ?? [];
  if (!links.length) return { query };
  const page = publicPage(links[0]!);
  if (!page || links.length !== 1) return;
  return { query, page };
}

export type WebTurn = { query: string; clarify?: string };
export function webTurn(words: string, previous?: WebTurn): WebTurn | undefined {
  const s = words.trim();
  if (previous?.clarify && /^[\p{L}’ʼ',. -]{2,60}$/u.test(s) &&
      !/погода|канал|відкрий|створи|пам’ят|знайди|стоп|скасуй|не треба|мо[яє]|домашн|дитин|передай|пароль|акці[їя]|що |як /iu.test(s))
    return { query: previous.query + " — " + s };
  if (previous && /^а?\s*(?:на )?(?:завтра|сьогодні|післязавтра|вихідних|на вихідних)[?!.]*$/iu.test(s))
    return { query: previous.query + ". Уточнення періоду: " + s };
  const explicit = /(?:пошукай|знайди|перевір|подивися|покажи).*(?:інтернет|мережі|онлайн|гугл|на сайті)|загугли|(?:знайди|пошукай) (?:мені )?(?:дані|інформацію|відомості) про|https?:\/\//iu.test(s);
  if (!explicit && /канал|youtube|ютуб|наш[іа] (?:дані|рішення)|урок|створи|запиши|додай|оплати|купи/iu.test(s)) return;
  if (!explicit && !/погод[аиуою](?!\p{L})|прогноз погоди|кінотеатр|кіносеанс|афіш[ауі]|акці[їяй].*(?:магазин|аврор)|знижки в|курс (?:євро|долара)|останні новини/iu.test(s)) return;
  if (/найближч|поруч зі мною|біля мене/iu.test(s) && !/біля (?!мене)|поруч з (?!і?мною)|районі|метро /iu.test(s))
    return { query: s, clarify: "Назви місто й район або орієнтир для пошуку." };
  return { query: s };
}

// A generated link is insufficient. Match it against actual tool output before speaking.
export function supportedAnswer(request: WebRequest, answer: { text: string; urls: string[] },
  found: { url: string }[], now: Date): WebResult {
  const evidence = new Set(found.map(item => publicPage(item.url)).filter(Boolean));
  const sources = [...new Set(answer.urls.map(publicPage).filter((url): url is string =>
    !!url && evidence.has(url) && (!request.page || url === request.page)))];
  if (!sources.length || sources.length !== answer.urls.length || !answer.text.trim() || /https?:\/\//iu.test(answer.text))
    return { reply: unavailable, sources: [] };
  return { reply: answer.text.trim(), sources, checkedAt: now.toISOString() };
}
