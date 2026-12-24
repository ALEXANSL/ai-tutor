import { describe, expect, it } from "vitest";
import { afterRound, coerceTurn, turnErrorReason, turnSchema, catalogCounts, clampRounds, continueWith, devPlanMarkdown, devPlanPath, displayTitle, exportPath, filterCatalog, groupByMonth, guessTopic, isArchived, planProblems, missingReplies, newSession, reachedConsensus, roundPrompt, sessionMarkdown, similarity, stalled, summaryPrompt, transcript, withCatalog, type BrainstormMessage, type CatalogItem } from "./brainstorm";

const now = "2026-12-03T20:00:00.000Z";
const turn = (round: number, speaker: "claude" | "gpt" | "gemini", agree = false, extra: Partial<BrainstormMessage> = {}): BrainstormMessage =>
  ({ round, speaker, text: `${speaker} r${round}`, position: "p", agree, consensus: agree ? "так" : "", costUsd: 0.05, at: now, ...extra });
const all = (round: number, agree = false) => [turn(round, "claude", agree), turn(round, "gpt", agree), turn(round, "gemini", agree)];

describe("brainstorm rules (D-152)", () => {
  it("clamps rounds per cycle to 1..10, default 5", () => {
    expect(clampRounds(0)).toBe(1);
    expect(clampRounds(50)).toBe(10);
    expect(clampRounds("abc")).toBe(5);
    expect(newSession("x", "  Питання ", 5, now)).toMatchObject({ question: "Питання", state: "running", round: 0, pauseAt: 5 });
  });

  it("keeps running until the cycle ends, then pauses for Alex", () => {
    let s = newSession("x", "q", 2, now);
    s = afterRound(s, 1, all(1), 0.15);
    expect(s.state).toBe("running");
    s = afterRound(s, 2, all(2), 0.15);
    expect(s.state).toBe("paused");
    expect(s.costUsd).toBeCloseTo(0.3);
    expect(s.messages).toHaveLength(6);
  });

  it("ends when the rest agree and one AI has been out for two rounds, instead of paying for repeats", () => {
    const without = (round: number, agree: boolean) => [turn(round, "claude", agree), turn(round, "gpt", agree), turn(round, "gemini", false, { error: "Gemini request rejected (402)" })];
    let s = newSession("x", "q", 8, now);
    s = afterRound(s, 1, without(1, false), 0.1);
    s = afterRound(s, 2, [...without(2, true).slice(1), turn(2, "claude", false)], 0.1);
    expect(s.state).toBe("running");
    s = afterRound(s, 3, without(3, true), 0.1);
    expect(s.state).toBe("finished");
    expect(s.note).toContain("Claude і ChatGPT дійшли згоди. Gemini не бере участі: на рахунку сервісу закінчились гроші");
    // One missed round may be a hiccup, and a lone AI agrees with nobody.
    let once = afterRound(newSession("x", "q", 8, now), 1, all(1), 0.1);
    once = afterRound(once, 2, without(2, true), 0.1);
    expect(once.state).toBe("running");
    const lone = (round: number) => without(round, true).map(t => (t.speaker === "gpt" ? { ...t, error: "timeout" } : t));
    expect(afterRound(afterRound(newSession("x", "q", 8, now), 1, lone(1), 0.1), 2, lone(2), 0.1).state).toBe("running");
  });

  it("stops early on consensus, but never in the opening round", () => {
    let s = newSession("x", "q", 5, now);
    s = afterRound(s, 1, all(1, true), 0.15);
    expect(s.state).toBe("running");
    s = afterRound(s, 2, all(2, true), 0.15);
    expect(s.state).toBe("consensus");
  });

  it("needs all three to agree, and a failed turn is not agreement", () => {
    const two = [turn(2, "claude", true), turn(2, "gpt", true), turn(2, "gemini", true, { error: "down", text: "" })];
    expect(reachedConsensus(two, 2)).toBe(false);
    expect(reachedConsensus([turn(3, "claude", true), turn(3, "gpt", false), turn(3, "gemini", true)], 3)).toBe(false);
  });

  it("pauses at the session cost cap, and continuing raises the cap", () => {
    let s = newSession("x", "q", 5, now);
    s = afterRound(s, 1, all(1), 3.2);
    expect(s.state).toBe("paused");
    expect(s.note).toMatch(/ліміт/);
    s = continueWith(s, "", 3, now);
    expect(s).toMatchObject({ state: "running", pauseAt: 4, costCapUsd: 6 });
  });

  it("pauses when no AI answered", () => {
    const failed = all(1).map(t => ({ ...t, error: "x", costUsd: 0 }));
    expect(afterRound(newSession("x", "q", 5, now), 1, failed, 0).state).toBe("paused");
  });

  it("adds Alex's comment to the discussion and tells the next round about it", () => {
    let s = afterRound(newSession("x", "Як?", 1, now), 1, all(1), 0.1);
    s = continueWith(s, "Дешевше, будь ласка", 2, now);
    expect(s.messages.at(-1)).toMatchObject({ speaker: "alex", round: 1, text: "Дешевше, будь ласка" });
    expect(transcript(s)).toContain("Коментар Алекса (після раунду 1)");
    const prompt = roundPrompt(s, "gemini", 2);
    expect(prompt).toContain("Ти — Gemini. Інші учасники: Claude і ChatGPT.");
    expect(prompt).toContain("Алекс щойно написав: «Дешевше, будь ласка»");
    expect(roundPrompt(newSession("x", "Як?", 1, now), "claude", 1)).toContain("перший раунд");
  });

  it("an empty comment adds nothing, and continuing clears the old summary", () => {
    const s = { ...afterRound(newSession("x", "q", 1, now), 1, all(1), 0.1), summary: { verdict: "v", agreed: [], disagreements: [], nextSteps: [], model: "m", costUsd: 0 } };
    const next = continueWith(s, "   ", 2, now);
    expect(next.messages).toHaveLength(3);
    expect(next.summary).toBeUndefined();
  });
});

describe("Gemini (and every AI) must answer the others (D-152 fix)", () => {
  const s = afterRound(newSession("abcdef12-0000-4000-8000-000000000000", "Як?", 5, now), 1, all(1), 0.1);

  it("round 2+ asks for a reply to each other participant by name", () => {
    const p = roundPrompt(s, "gemini", 2);
    expect(p).toContain("у полі replies дай окрему відповідь КОЖНОМУ з них (Claude і ChatGPT)");
    expect(p).toContain("- Claude (раунд 1): позиція");
    expect(p).toContain("Не звертайся до Алекса");
  });

  it("finds who a turn ignored, skipping silent participants and round 1", () => {
    expect(missingReplies(s, "gemini", 1, [])).toEqual([]);
    expect(missingReplies(s, "gemini", 2, [])).toEqual(["Claude", "ChatGPT"]);
    expect(missingReplies(s, "gemini", 2, [{ to: "Claude", stance: "згоден", point: "так" }])).toEqual(["ChatGPT"]);
    const gptDown = afterRound(newSession("x", "q", 5, now), 1, [turn(1, "claude"), turn(1, "gpt", false, { error: "x", text: "" }), turn(1, "gemini")], 0);
    expect(missingReplies(gptDown, "gemini", 2, [{ to: "Claude", stance: "доповнюю", point: "і ще" }])).toEqual([]);
  });

  it("the transcript keeps each turn's replies for the next round and for agents", () => {
    const r2 = afterRound(s, 2, [turn(2, "claude"), turn(2, "gpt"), turn(2, "gemini", false, { replies: [{ to: "Claude", stance: "не згоден", point: "дорого" }] })], 0.1);
    expect(transcript(r2)).toContain("- Claude (не згоден): дорого");
    const md = sessionMarkdown({ ...r2, summary: { verdict: "Робимо квест", agreed: ["квест"], disagreements: [], nextSteps: ["пілот"], model: "m", costUsd: 0 } });
    expect(md).toContain("# Мозковий штурм ШІ: Як?");
    expect(md).toContain("## Підсумок\n\nРобимо квест");
    expect(md).toContain("- **Claude** — не згоден: дорого");
    expect(exportPath(r2)).toBe("brainstorm-2026-12-03-abcdef12.md");
  });
});

describe("«Почати розробку»: Claude and Codex split the work (D-167)", () => {
  const task = (id: string, owner: "claude" | "codex", area: string[], dependsOn: string[] = []) =>
    ({ id, title: `задача ${id}`, owner, why: "бо так домовились", area, dependsOn, acceptance: ["тести зелені"] });

  it("accepts a clean split", () => {
    expect(planProblems({ tasks: [task("T1", "claude", ["app/src/lib/x.ts"]), task("T2", "codex", ["app/src/server/y/"], ["T1"])] })).toEqual([]);
  });

  it("flags two agents touching the same file or folder", () => {
    expect(planProblems({ tasks: [task("T1", "claude", ["app/src/server/y"]), task("T2", "codex", ["./app/src/server/y/z.ts"])] }))
      .toEqual(["T1 (claude) і T2 (codex) змінюють те саме: app/src/server/y"]);
    expect(planProblems({ tasks: [task("T1", "claude", ["a.ts"]), task("T2", "claude", ["a.ts"])] })).toEqual([]);
  });

  it("flags unknown dependencies, duplicate ids and cycles", () => {
    expect(planProblems({ tasks: [task("T1", "claude", ["a"], ["T9"])] })).toEqual(["T1 залежить від невідомої T9"]);
    expect(planProblems({ tasks: [task("T1", "claude", ["a"]), task("T1", "codex", ["b"])] })).toContain("номери задач повторюються");
    expect(planProblems({ tasks: [task("T1", "claude", ["a"], ["T2"]), task("T2", "codex", ["b"], ["T1"])] })).toEqual(["задачі чекають одна на одну по колу"]);
  });

  it("writes a plan file both agents follow", () => {
    const s = { ...newSession("abcdef12-0000-4000-8000-000000000000", "Квест з історії", 5, now), state: "finished" as const };
    const md = devPlanMarkdown(s, { goal: "Пілот квесту", tasks: [task("T1", "claude", ["app/prompts/quest.md"]), task("T2", "codex", ["app/src/lib/quest.ts"], ["T1"])], needsAlex: ["Обрати тему"], notes: "Codex погодився", drafter: "anthropic/claude-opus-5-5", reviewer: "openai/gpt-5.4", costUsd: 0.12, createdAt: now });
    expect(devPlanPath(s)).toBe("brainstorm-2026-12-03-abcdef12-plan.md");
    expect(md).toContain("Репозиторій публічний");
    expect(md).toContain("## Claude Code\n\n### T1. задача T1");
    expect(md).toContain("## Codex\n\n### T2. задача T2");
    expect(md).toContain("- **Чекає на:** T1");
    expect(md).toContain("`[plan abcdef12 T1] …`");
    expect(md).toContain("## Потрібно від Алекса до старту\n\n- Обрати тему");
  });
});

describe("catalogue: archive, topics, search (D-168)", () => {
  const item = (over: Partial<CatalogItem>): CatalogItem => ({ id: "1", question: "q", state: "paused", round: 2, costUsd: 0.2, createdAt: now, updatedAt: now, ...over });

  it("finished discussions go to the archive by themselves; Alex can move either way", () => {
    expect(isArchived({ state: "paused" })).toBe(false);
    expect(isArchived({ state: "finished" })).toBe(true);
    expect(isArchived({ state: "consensus", archived: false })).toBe(false);
    expect(isArchived({ state: "paused", archived: true })).toBe(true);
  });

  it("continuing an archived discussion brings it back to current", () => {
    const s = { ...afterRound(newSession("x", "q", 1, now), 1, all(1), 0.1), archived: true };
    expect(continueWith(s, "", 1, now).archived).toBeUndefined();
  });

  it("guesses a topic for free at the start", () => {
    expect(newSession("x", "Як розкрутити YouTube-канал?", 5, now).topic).toBe("youtube");
    expect(guessTopic("Як зробити уроки історії цікавішими?")).toBe("lessons");
    expect(guessTopic("Скільки коштуватиме тариф?")).toBe("money");
    expect(guessTopic("Що приготувати?")).toBe("other");
  });

  it("filters by tab, topic and every search word; newest activity first", () => {
    const items = [
      item({ id: "a", question: "Квест з історії", state: "finished", topic: "lessons", tags: ["квест"], verdict: "Робимо пілот", updatedAt: "2026-12-01T00:00:00Z" }),
      item({ id: "b", question: "Обкладинки для YouTube", topic: "youtube", updatedAt: "2026-12-05T00:00:00Z" }),
      item({ id: "c", question: "Озвучка уроків", topic: "lessons", updatedAt: "2026-11-20T00:00:00Z" }),
    ];
    expect(filterCatalog(items, {}).map(i => i.id)).toEqual(["b", "c"]);
    expect(filterCatalog(items, { view: "archive" }).map(i => i.id)).toEqual(["a"]);
    expect(filterCatalog(items, { view: "all", topic: "lessons" }).map(i => i.id)).toEqual(["a", "c"]);
    expect(filterCatalog(items, { view: "all", q: "ПІЛОТ квест" }).map(i => i.id)).toEqual(["a"]);
    expect(filterCatalog(items, { view: "all", q: "пілот обкладинки" })).toEqual([]);
    expect(catalogCounts(items)).toEqual({ active: 2, archive: 1, all: 3 });
    expect(groupByMonth(filterCatalog(items, { view: "all" })).map(g => [g.label, g.items.length])).toEqual([["Грудень 2026", 2], ["Листопад 2026", 1]]);
  });

  it("names the discussion: its title, else the question's first line", () => {
    expect(displayTitle({ title: " Квест ", question: "довге питання" })).toBe("Квест");
    expect(displayTitle({ question: "Перший рядок\nдругий" })).toBe("Перший рядок");
    expect(displayTitle({ question: "я".repeat(200) })).toHaveLength(90);
  });

  it("the summary files the discussion unless Alex already did", () => {
    const s = newSession("x", "q", 5, now);
    expect(withCatalog(s, { title: "Квест з історії", topic: "lessons", tags: ["#Квест", "квест", "Історія"] })).toMatchObject({ title: "Квест з історії", topic: "lessons", tags: ["квест", "історія"] });
    const mine = { ...s, title: "Моя назва", topic: "app" as const, catalogByAlex: true };
    expect(withCatalog(mine, { title: "Інша", topic: "lessons", tags: ["а"] })).toMatchObject({ title: "Моя назва", topic: "app", tags: ["а"] });
  });

  it("a follow-up discussion starts from the earlier conclusion", () => {
    const s = { ...newSession("x", "А що далі?", 5, now), basedOn: { id: "old", title: "Квест", verdict: "Робимо пілот квесту" } };
    expect(roundPrompt(s, "claude", 1)).toContain("Це продовження попереднього обговорення «Квест». Його висновок:\nРобимо пілот квесту");
    expect(summaryPrompt(s)).toContain("Робимо пілот квесту");
    expect(sessionMarkdown(s)).toContain("- Продовження обговорення «Квест» (`old`)");
  });
});

describe("Gemini's close-but-not-exact turns are kept (D-152 fix 2)", () => {
  it("normalises names, stances, maps and prose around the JSON", () => {
    const raw = 'Ось відповідь: {"replies":{"GPT":{"stance":"частково згоден","point":"дорого"},"Claude":"так, квест"},"message":"Пропоную пілот.","agree":"false"}';
    expect(turnSchema.parse(coerceTurn(raw))).toEqual({
      replies: [{ to: "ChatGPT", stance: "доповнюю", point: "дорого" }, { to: "Claude", stance: "згоден", point: "так, квест" }],
      message: "Пропоную пілот.", position: "Пропоную пілот.", agree: false, consensus: "",
    });
    expect(turnSchema.parse(coerceTurn({ result: { message: "Ні.", replies: [{ to: "Claude", stance: "Не згоден", point: "ризик" }, { to: "Алекс", point: "x" }], agree: true, consensus: "так" } })))
      .toMatchObject({ replies: [{ to: "Claude", stance: "не згоден", point: "ризик" }], agree: true, consensus: "так" });
  });

  it("explains a missed turn in plain words", () => {
    expect(turnErrorReason("gemini STUDIO-AI-INCOMPLETE")).toMatch(/обірвалась/);
    expect(turnErrorReason("gemini STUDIO-AI-OUTPUT-SCHEMA replies.0.stance")).toMatch(/формат/);
    expect(turnErrorReason("Gemini request rejected")).toMatch(/відхилив/);
  });
});

describe("D-179 stop when the discussion repeats itself", () => {
  const turn = (round: number, speaker: "claude" | "gpt" | "gemini", position: string, agree = false) =>
    ({ round, speaker, text: position, position, agree, at: "x" });
  const P = { claude: "Робимо каталог відео з фільтрами за предметом і класом", gpt: "Спершу кешувати список уроків, потім фільтри", gemini: "Додати пошук за темою в каталог відео" };
  const rounds = (from: number, to: number, change?: number) => {
    const out = [];
    for (let r = from; r <= to; r++) for (const a of ["claude", "gpt", "gemini"] as const) out.push(turn(r, a, r === change && a === "gpt" ? "Зовсім інша ідея: окремий застосунок для вчителів" : `${P[a]}${r % 2 ? "." : " — так"}`));
    return out;
  };

  it("measures how much two positions repeat, ignoring Ukrainian endings", () => {
    expect(similarity("Робимо каталог відео з фільтрами", "Робити каталогу відео з фільтром")).toBeGreaterThan(0.7);
    expect(similarity("каталог відео", "окремий застосунок для вчителів")).toBe(0);
  });

  it("stops after two rounds without movement, not earlier and not after Alex spoke", () => {
    expect(stalled(rounds(1, 3), 3)).toBe(false);
    expect(stalled(rounds(1, 5), 5)).toBe(true);
    expect(stalled(rounds(1, 5, 5), 5)).toBe(false);
    expect(stalled(rounds(1, 5, 4), 5)).toBe(false);
    expect(stalled([...rounds(1, 5), { round: 4, speaker: "alex", text: "а як щодо вартості?", at: "x" }], 5)).toBe(false);
  });

  it("finishes the session with a note instead of running more paid rounds", () => {
    const msgs = rounds(1, 4);
    const s = { ...newSession("id", "q", 10, "now"), round: 4, messages: msgs };
    const next = afterRound(s, 5, rounds(5, 5), 0.3);
    expect(next.state).toBe("finished");
    expect(next.note).toContain("не змінювались");
  });
});
