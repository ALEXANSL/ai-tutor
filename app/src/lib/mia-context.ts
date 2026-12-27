type Pair = { question: string; answer: string };
export type MemoryRow = Pair & { session: string };
const recall = /^(?:(?:мі[ая]|а|нагадай)[, ]+)*(?:про що (?:ми |з тобою )?(?:говорили|розмовляли|спілкувалися)|на чому (?:ми )?зупинилися|що (?:ми )?обговорювали|що ти пам[’ʼ']ятаєш|що я казав)(?: (?:минулого разу|раніше|про .+|у минулій розмові))?[.?!]*$/iu;
const skip = /^(?:так|ні|добре|стоп|відкрий|підтверджую|перейти без збереження|привіт|дякую)[.!?]*$/iu;
const tokens = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? [])
  .filter(t => !/^(говорили|памятаєш|нагадай|обговорювали|розкажи|можеш|давай|знову|минулого|розмові|продовжимо)$/.test(t))
  .map(t => t.slice(0,5)));

// Inputs newest first. Keep prior speech as quoted data only, never replay actions.
export function contextFor(words: string, rows: MemoryRow[], session: string) {
  const explicit = recall.test(words.trim());
  const term = words.match(/\sпро\s+(.+?)[.!?]*$/iu)?.[1];
  const keys = tokens(explicit ? term ?? "" : words);
  const candidates = rows.filter(row => !skip.test(row.question) && !recall.test(row.question))
    .map(row => {
      const terms = tokens(row.question);
      return { row, score: [...keys].filter(t => terms.has(t)).length };
    });
  const older = candidates.filter(x => x.row.session !== session);
  const recent = candidates.filter(x => x.row.session === session);
  const best = older.filter(x => x.score).sort((a,b) => b.score - a.score)[0];
  const chosen = best ?? (!keys.size ? older[0] : undefined);
  const memory = [best, ...recent.slice(0,4).reverse()].flatMap(item => item ? [{
    question: item.row.question.slice(0,320), answer: item.row.answer.slice(0,320),
  }] : []);
  return { memory, explicit, quote: chosen?.row.question.slice(0,180) };
}

export function localReply(words: string) {
  if (/пожартуй|пожартуємо|анекдот/iu.test(words)) return "Чому кіт сів на клавіатуру? Бо побачив мишку.";
  if (/^(?:важкий|складний|втомився|важко)/iu.test(words)) return "Хочеш розповісти, що сталося, чи краще трохи відволіктися?";
  if (/як (?:пройшов )?твій день/iu.test(words)) return "Рада тебе чути. Як минув твій день?";
  return "Зараз доступні команди й пошук у недавніх розмовах. Для довільної відповіді потрібен розмовний ШІ.";
}
