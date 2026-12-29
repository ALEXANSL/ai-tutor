"use client";

import { coursePlan } from "./plans";
import React, { useState } from "react";
import {
  agents,
  skills,
  metrics,
  threshold,
  shortlist,
  status,
  valid,
  type Metric,
} from "./research";
import { sources, topics } from "./fixtures";
import { monitor } from "./monitor";

const tabs = ["Теми курсів", "Команда", "Скіли", "Джерела"];
const primary =
  "min-h-11 rounded-xl bg-p-primary px-4 font-semibold text-white";
const secondary = "min-h-11 rounded-xl border border-p-line px-3";
const card = "grid gap-3 rounded-2xl border border-p-line p-4";
const input =
  "block min-h-11 w-full rounded-xl border border-p-line bg-transparent px-3";

export default function Lab() {
  const [tab, select] = useState(0);
  const [team, setTeam] = useState(agents);
  const [catalog, setCatalog] = useState(skills);
  const [rows, setRows] = useState(sources);
  const [day, setDay] = useState(0);
  const [message, report] = useState("");
  const [market, setMarket] = useState(topics);
  const results = shortlist(market, rows, day, team, catalog);
  const [count, setCount] = useState(4);
  const [fixed, setFixed] = useState("");
  const [rate, setRate] = useState("");
  const picks = results
    .filter((t) => t.ready)
    .map((t) => ({
      signals: t,
      plan: coursePlan(t.title, count, fixed, rate),
    }));
  function form(
    label: string,
    fields: React.ReactNode,
    save: (data: FormData) => boolean,
  ) {
    return (
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const el = e.currentTarget;
          if (save(new FormData(el))) {
            el.reset();
            report("Збережено в демо. Оцінки тем перераховано.");
          }
        }}
      >
        {fields}
        <button className={primary}>{label}</button>
      </form>
    );
  }
  const number = (label: string, name: string, value?: number) => (
    <label>
      {label}
      <input
        className={input}
        type="number"
        name={name}
        min={0}
        max={10000}
        required
        defaultValue={value}
      />
    </label>
  );
  const nameField = (
    <label>
      Назва
      <input required maxLength={60} className={input} name="name" />
    </label>
  );
  function unique(name: string, list: { name: string }[]) {
    if (name && !list.some((x) => x.name.toLowerCase() === name.toLowerCase()))
      return true;
    report("Введіть непорожню унікальну назву.");
    return false;
  }
  return (
    <section className="mx-auto grid max-w-4xl gap-5 p-4">
      <h1 className="text-2xl font-bold">Майстерня агентів</h1>
      <p>
        Демо на вигаданих даних. Правила працюють локально, без викликів ШІ.
        Зміни зникнуть після перезавантаження.
      </p>
      <div className="flex flex-wrap gap-2">
        {tabs.map((label, i) => (
          <button
            className={tab === i ? primary : secondary}
            aria-pressed={tab === i}
            key={label}
            onClick={() => {
              select(i);
              report("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p role="status">{message}</p>
      {tab === 0 && (
        <>
          <h2 className="text-xl font-bold">
            {results[0]?.ready
              ? "Демо · кандидат на курс · " + results[0].title
              : "Поки немає теми для розгляду"}
          </h2>
          <p>
            Потрібна згода всієї команди та два різні актуальні джерела без
            відкритих зауважень. Серед відібраних тем першою йде та, де попит
            зростає найшвидше.
          </p>
          <section className={card}>
            <h3 className="font-bold">План серії на YouTube · одна тема</h3>
            <label>
              Кількість модулів по 20 хв
              <select
                className={input}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
              >
                <option value={4}>4 · 80 хв</option>
                <option value={5}>5 · 100 хв</option>
              </select>
            </label>
            <label>
              Підготовка одного курсу, USD
              <input
                className={input}
                type="number"
                min="0"
                step="0.01"
                value={fixed}
                onChange={(e) => setFixed(e.target.value)}
              />
            </label>
            <label>
              Виробництво хвилини, USD
              <input
                className={input}
                type="number"
                min="0"
                step="0.01"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
            </label>
            {picks.map(
              ({ plan: p }) =>
                p && (
                  <details key={p.title}>
                    <summary className="cursor-pointer py-3 font-bold">
                      {p.title} ·{" "}
                      {p.budgetUSD === null
                        ? "Вкажіть обидві ставки"
                        : "$" + p.budgetUSD.toFixed(2)}
                    </summary>
                    <p>{p.level}</p>
                    <p>{p.tools}</p>
                    <p>{p.owner}</p>
                    <ol className="list-decimal pl-6">
                      {p.modules.map((m) => (
                        <li key={m.topic}>{m.topic} · 20 хв</li>
                      ))}
                    </ol>
                  </details>
                ),
            )}
            {picks.length > 0 && (
              <a
                className="py-3 font-bold underline"
                download="demo-courses.json"
                href={
                  "data:application/json;charset=utf-8," +
                  encodeURIComponent(
                    JSON.stringify(
                      { demo: true, day, fixed, rate, picks },
                      null,
                      2,
                    ),
                  )
                }
              >
                Зберегти рекомендації й програми на пристрій ({picks.length})
              </a>
            )}
          </section>
          {results.map((t) => (
            <article className={card} key={t.title}>
              <h3 className="font-bold">
                {t.title} · {t.ready ? "До розгляду" : "Відкладено"}
              </h3>
              {t.verdicts.map((v) => (
                <p key={v.name}>
                  {v.pass ? "✓" : "✗"} {v.name} · {metrics[v.metric]} —{" "}
                  {v.value}, мінімум {v.cut}
                </p>
              ))}
              {rows
                .filter(
                  (r) => r.topic === t.title && status(r, day) !== "Без змін",
                )
                .map((r) => (
                  <p key={r.lesson}>
                    {r.lesson} · {status(r, day)}
                  </p>
                ))}
            </article>
          ))}
          <details className={card}>
            <summary>Змінити демодані ринку</summary>
            {market.map((t, i) => (
              <div key={t.title} className="py-3">
                <h3>{t.title}</h3>
                {form(
                  "Перерахувати",
                  <>
                    {number(metrics.demand, "demand", t.demand)}
                    {number(metrics.news, "news", t.news)}
                    {number(metrics.gap, "gap", t.gap)}
                  </>,
                  (data) => {
                    setMarket(
                      market.map((m, j) =>
                        i === j
                          ? {
                              ...m,
                              demand: Number(data.get("demand")),
                              news: Number(data.get("news")),
                              gap: Number(data.get("gap")),
                            }
                          : m,
                      ),
                    );
                    return true;
                  },
                )}
              </div>
            ))}
          </details>
        </>
      )}
      {tab === 1 && (
        <>
          <div className={card}>
            {form(
              "Створити агента",
              <>
                {nameField}
                <label>
                  Скіл
                  <select className={input} name="skill">
                    {catalog.map((s, i) => (
                      <option key={s.name} value={i}>
                        {s.name} · v{s.versions.length}
                      </option>
                    ))}
                  </select>
                </label>
              </>,
              (data) => {
                const name = String(data.get("name")).trim(),
                  skill = Number(data.get("skill"));
                if (!unique(name, team)) return false;
                setTeam([
                  ...team,
                  {
                    name,
                    skill,
                    version: catalog[skill]!.versions.length,
                    examples: [],
                  },
                ]);
                return true;
              },
            )}
          </div>
          <p>
            Приклад навчає агента підбирати мінімум. Якщо 20 замало, новий
            мінімум буде щонайменше 21. Решта агентів не зміниться.
          </p>
          {team.map((a, i) => {
            const s = catalog[a.skill]!;
            const active = a.examples.filter((x) => x.version === a.version);
            const update = (change: Partial<typeof a>) => {
              setTeam(team.map((b, j) => (i === j ? { ...a, ...change } : b)));
              report("Рішення команди перераховано.");
            };
            return (
              <article className={card} key={a.name}>
                <h3 className="font-bold">
                  {a.name} · {s.name}
                </h3>
                <label>
                  Версія скіла
                  <select
                    className={input}
                    value={a.version}
                    onChange={(e) =>
                      update({ version: Number(e.target.value) })
                    }
                  >
                    {s.versions.map((v, j) => (
                      <option key={j} value={j + 1}>
                        v{j + 1} · базовий мінімум {v}
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  Мінімум після навчання —{" "}
                  {threshold(s.versions[a.version - 1]!, active)}
                </p>
                {active.map((x) => (
                  <p key={x.value}>
                    {x.value} — {x.pass ? "достатньо" : "замало"}
                  </p>
                ))}
                {active.length > 0 && (
                  <button
                    className={secondary}
                    onClick={() =>
                      update({
                        examples: a.examples.filter((x) => x !== active.at(-1)),
                      })
                    }
                  >
                    Скасувати останній приклад
                  </button>
                )}
                {form(
                  "Навчити на прикладі",
                  <>
                    {number(metrics[s.metric], "example")}
                    <label>
                      Оцінка
                      <select name="decision" className={input}>
                        <option value="no">Замало</option>
                        <option value="yes">Достатньо</option>
                      </select>
                    </label>
                  </>,
                  (data) => {
                    const value = Number(data.get("example"));
                    const examples = [
                      ...a.examples,
                      {
                        version: a.version,
                        value,
                        pass: data.get("decision") === "yes",
                      },
                    ];
                    if (
                      active.some((x) => x.value === value) ||
                      threshold(
                        s.versions[a.version - 1]!,
                        examples.filter((x) => x.version === a.version),
                      ) === null
                    ) {
                      report(
                        "Приклад повторюється або суперечить попереднім оцінкам.",
                      );
                      return false;
                    }
                    update({ examples });
                    return true;
                  },
                )}
                {i >= agents.length && (
                  <button
                    className={secondary}
                    onClick={() => {
                      setTeam(team.filter((b) => b !== a));
                      report("Агента вилучено з команди.");
                    }}
                  >
                    Вилучити з команди
                  </button>
                )}
              </article>
            );
          })}
        </>
      )}
      {tab === 2 && (
        <>
          <div className={card}>
            {form(
              "Створити скіл",
              <>
                {nameField}
                <label>
                  Показник
                  <select className={input} name="metric">
                    {Object.entries(metrics).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                {number("Мінімум", "min")}
              </>,
              (data) => {
                const name = String(data.get("name")).trim();
                if (!unique(name, catalog)) return false;
                setCatalog([
                  ...catalog,
                  {
                    name,
                    metric: data.get("metric") as Metric,
                    versions: [Number(data.get("min"))],
                  },
                ]);
                return true;
              },
            )}
          </div>
          <p>
            Нова версія не змінює чинних агентів. Виберіть її у вкладці
            «Команда», щоб застосувати або повернути попередню.
          </p>
          {catalog.map((s, i) => (
            <article key={s.name} className={card}>
              <h3 className="font-bold">{s.name}</h3>
              <p>
                {metrics[s.metric]} ·{" "}
                {s.versions.map((v, j) => "v" + (j + 1) + " ≥ " + v).join(", ")}
              </p>
              {form("Додати версію", number("Новий мінімум", "min"), (data) => {
                const n = Number(data.get("min"));
                if (!valid(n) || n === s.versions.at(-1)) {
                  report("Введіть інший мінімум.");
                  return false;
                }
                setCatalog(
                  catalog.map((r, j) =>
                    i === j ? { ...r, versions: [...s.versions, n] } : r,
                  ),
                );
                return true;
              })}
            </article>
          ))}
        </>
      )}
      {tab === 3 && (
        <>
          <p>
            День {day}. Симуляція перевіряє довідки щодня, дослідження щотижня.
            На другий день зміниться довідка про таблиці. Зміна або збій зупиняє
            рекомендацію до перевірки.
          </p>
          <button
            className={primary}
            onClick={async () => {
              const next = day + 1;
              setRows(
                await monitor(rows, next, async (_publisher, lesson) => {
                  if (next === 3 && lesson === sources[2]!.lesson)
                    throw new Error("Offline");
                  return lesson === sources[4]!.lesson ||
                    (next >= 2 && lesson === sources[0]!.lesson)
                    ? "v2"
                    : "v1";
                }),
              );
              setDay(next);
              report("Перевірено джерела за графіком.");
            }}
          >
            Перевірити наступний день
          </button>
          {rows.map((r) => (
            <article className={card} key={r.lesson}>
              <h3 className="font-bold">{r.lesson}</h3>
              <p>
                {r.publisher} · {status(r, day)}
              </p>
              <p>
                Схвалено {r.approved} · отримано {r.observed ?? "—"} · остання
                успішна перевірка — день {r.checked}
              </p>
              {r.observed && r.observed !== r.approved && (
                <button
                  className={secondary}
                  onClick={() => {
                    setRows(
                      rows.map((x) =>
                        x === r ? { ...x, approved: r.observed! } : x,
                      ),
                    );
                    report("Перегляд демоуроку підтверджено.");
                  }}
                >
                  Імітувати схвалення редактором
                </button>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
