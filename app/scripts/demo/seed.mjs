/** Made-up family for the demo stand (stand.mjs). Nothing here comes from the real database. */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { Mp3Encoder } from "@breezystack/lamejs";
import { chromium } from "playwright";
import { APP_URL, EMAILS, GATEWAY_URL } from "./config.mjs";

const must = ({ data, error }, what) => { if (error) throw new Error(`${what}: ${error.message}`); return data; };

/** Cloud containers ship their own Chromium; elsewhere Playwright uses its own. */
export const launchBrowser = () => chromium.launch(existsSync("/opt/pw-browsers/chromium") ? { executablePath: "/opt/pw-browsers/chromium" } : {});

/** Two quiet seconds: the player gets a real MP3 without any paid voice. */
function silentMp3() {
  const encoder = new Mp3Encoder(1, 44100, 64);
  return Buffer.concat([encoder.encodeBuffer(new Int16Array(88200)), encoder.flush()].map((part) => Buffer.from(part)));
}

const LESSONS = [
  { subject: "history", title: "Афіни та Спарта", slides: ["Два міста Стародавньої Греції", "Як жили в Афінах", "Як виховували у Спарті", "Що запам’ятати"] },
  { subject: "math", title: "Звичайні дроби", slides: ["Що таке дріб", "Чисельник і знаменник", "Порівнюємо дроби"] },
  { subject: "geography", title: "Материки й океани", slides: ["Шість материків", "П’ять океанів", "Знайди на карті"] },
];
const TOPICS = {
  math: ["Звичайні дроби", "Додавання дробів", "Відсотки"],
  history: ["Афіни та Спарта", "Олімпійські ігри"],
  geography: ["Материки й океани", "Гори та рівнини"],
  ukrainian_language: ["Іменник", "Прикметник"],
};
/** A textbook-style maths lesson (/math-course-v2/…): theory, and exercises whose hint and solution open on request. */
const MATH_LESSON = {
  topic: "Додавання дробів",
  objectives: ["Додавати дроби з різними знаменниками"],
  screens: [
    { role: "theory", title: "Спільний знаменник", display_md: "Щоб додати дроби з різними знаменниками, спершу зведи їх до спільного: $\\frac{1}{2} + \\frac{1}{4} = \\frac{2}{4} + \\frac{1}{4} = \\frac{3}{4}$." },
  ],
  exercises: [
    { text: "Обчисли: $\\frac{1}{2} + \\frac{1}{3}$.", hint: "Знайди число, яке ділиться і на 2, і на 3.",
      parts: [{ label: "", steps_md: ["Спільний знаменник: $6$.", "$\\frac{1}{2} = \\frac{3}{6}$, $\\frac{1}{3} = \\frac{2}{6}$.", "$\\frac{3}{6} + \\frac{2}{6} = \\frac{5}{6}$."], answer_md: "$\\frac{5}{6}$" }] },
    { text: "Обчисли: а) $\\frac{1}{4} + \\frac{3}{8}$; б) $\\frac{2}{5} + \\frac{1}{10}$.", hint: "В обох прикладах більший знаменник ділиться на менший.",
      parts: [
        { label: "а", steps_md: ["$\\frac{1}{4} = \\frac{2}{8}$.", "$\\frac{2}{8} + \\frac{3}{8} = \\frac{5}{8}$."], answer_md: "$\\frac{5}{8}$" },
        { label: "б", steps_md: ["$\\frac{2}{5} = \\frac{4}{10}$.", "$\\frac{4}{10} + \\frac{1}{10} = \\frac{5}{10} = \\frac{1}{2}$."], answer_md: "$\\frac{1}{2}$" },
      ] },
    { text: "Стрічку завдовжки 12 м розрізали на 4 однакові частини. Яка довжина однієї частини?", hint: "",
      parts: [{ label: "", steps_md: ["$12 : 4 = 3$ (м) — довжина однієї частини."], answer_md: "3 м" }] },
  ],
};

async function seedMathLesson(db, family, subjectId) {
  const own = { owner_family_id: family };
  const topic = must(await db.from("topics").select("id").eq("owner_family_id", family).eq("title", MATH_LESSON.topic).single(), "maths topic");
  const pack = must(await db.from("course_v2_packages").insert({ ...own, subject_id: subjectId, package_key: "demo_math", title: "Демо-підручник з математики", grade: 6 }).select("id").single(), "maths package");
  const lesson = must(await db.from("course_v2_lessons").insert({ ...own, package_id: pack.id, subject_id: subjectId, topic_id: topic.id, lesson_key: "demo_1", order_no: 1, kind: "lesson",
    title: MATH_LESSON.topic, objectives: MATH_LESSON.objectives }).select("id").single(), "maths lesson");
  must(await db.from("course_v2_screens").insert(MATH_LESSON.screens.map((screen, i) => ({ ...own, lesson_id: lesson.id, screen_key: `s${i + 1}`, order_no: i + 1, narration: screen.title, ...screen }))), "maths screens");
  for (const [i, { text, hint, parts }] of MATH_LESSON.exercises.entries()) {
    const exercise = must(await db.from("course_v2_exercises").insert({ ...own, package_id: pack.id, lesson_id: lesson.id, exercise_key: `e${i + 1}`, original_number: String(i + 1), display_md: text, narration: `Вправа ${i + 1}` })
      .select("id").single(), "maths exercise");
    must(await db.from("course_v2_exercise_solutions").insert({ ...own, exercise_id: exercise.id, hint, parts }), "maths solution");
  }
}

async function slidesPdf(browser, lesson) {
  const page = await browser.newPage();
  await page.setContent(`<style>@page{size:1280px 720px;margin:0}body{margin:0;font-family:sans-serif}section{width:1280px;height:720px;box-sizing:border-box;padding:90px;page-break-after:always;background:#fff7ec}
    h1{font-size:64px;color:#2f2a6b}p{font-size:32px}</style>${lesson.slides.map((text, i) => `<section><p>${lesson.title}</p><h1>${text}</h1><p>Демо-слайд ${i + 1} з ${lesson.slides.length}</p></section>`).join("")}`);
  const pdf = await page.pdf({ width: "1280px", height: "720px", printBackground: true });
  await page.close();
  return pdf;
}

export async function seed({ secrets }) {
  const db = createClient(GATEWAY_URL, secrets.service, { auth: { persistSession: false, autoRefreshToken: false } });
  const defaults = JSON.parse(readFileSync(new URL("../../config/family-defaults.json", import.meta.url), "utf8"));
  let family = "", childUser = "";
  for (const role of ["parent", "child"]) {
    const { user } = must(await db.auth.admin.createUser({ email: EMAILS[role], password: secrets.userPassword, email_confirm: true }), `create ${role}`);
    const row = must(await db.rpc("register_app_user", { p_auth_user_id: user.id, p_role: role, p_defaults: defaults }).single(), `register ${role}`);
    family = row.family_id;
    if (role === "child") childUser = row.app_user_id;
  }
  const profile = must(await db.from("child_profile").update({ nickname: "Демо", tutor_name: "Ліра", tutor_name_source: "suggested", onboarding_completed_at: new Date().toISOString() })
    .eq("app_user_id", childUser).select("id").single(), "child profile");
  must(await db.from("subjects").update({ active: true }).eq("owner_family_id", family).eq("is_stub", false), "subjects");
  const subjects = Object.fromEntries(must(await db.from("subjects").select("id,code").eq("owner_family_id", family), "subjects").map((s) => [s.code, s.id]));
  must(await db.from("topics").insert(Object.entries(TOPICS).flatMap(([code, titles]) => titles.map((title, i) => ({
    owner_family_id: family, subject_id: subjects[code], title, sort_order: i, is_current: i === 0, grade: 6 })))), "topics");
  await seedMathLesson(db, family, subjects.math);

  // Homework in the school diary: today and the day after tomorrow.
  const day = (shift) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kiev" }).format(new Date(Date.now() + shift * 86_400_000));
  const homework = [["math", "Математика", "Вправи 1–3 на додавання дробів", 0], ["history", "Історія", "Намалювати план Афін", 2]];
  must(await db.from("jobs").insert(homework.map(([code, subject, text, due], i) => ({
    family_id: family, type: "eschool.entry", status: "done", payload: {
      version: 1, revision: 1, childId: profile.id, identity: { schoolId: 1, pupilId: 1, classLabel: "6-Демо" },
      source: { externalId: `homework:${i + 1}`, kind: "homework", appointmentId: i + 1, subjectExternalId: null, subject, lessonDate: day(-1), dueDate: day(due), topic: "", text, attachments: 0, cancelled: false },
      capturedAt: new Date().toISOString(), syncedAt: new Date().toISOString(), status: "todo", changed: false, subjectId: subjects[code], topicId: null, lessonHref: null, workHref: null,
    } }))), "homework");
  // Past lessons in the diary: the handbooks mark passed, current and next topics by them.
  const pastLessons = [["math", "Математика", "Відсоткові розрахунки", -10], ["math", "Математика", "Коло. Довжина кола", -6], ["math", "Математика", "Круг. Площа круга", -3],
    ["ukrainian_language", "Українська мова", "Відмінки іменників", -9], ["ukrainian_language", "Українська мова", "Написання складних іменників", -5], ["ukrainian_language", "Українська мова", "Ступені порівняння прикметників", -2]];
  must(await db.from("jobs").insert(pastLessons.map(([code, subject, topic, shift], i) => ({
    family_id: family, type: "eschool.entry", status: "done", payload: {
      version: 1, revision: 1, childId: profile.id, identity: { schoolId: 1, pupilId: 1, classLabel: "6-Демо" },
      source: { externalId: `lesson:${100 + i}`, kind: "lesson", appointmentId: 100 + i, subjectExternalId: null, subject, lessonDate: day(shift), dueDate: null, topic, text: "", attachments: 0, cancelled: false },
      capturedAt: new Date().toISOString(), syncedAt: new Date().toISOString(), status: "done", changed: false, subjectId: subjects[code], topicId: null, lessonHref: null, workHref: null,
    } }))), "past lessons");

  // Published narrated presentations with real slides and silent sound.
  if (!must(await db.storage.listBuckets(), "buckets").some((b) => b.id === "audiobooks")) must(await db.storage.createBucket("audiobooks", { public: false }), "audio bucket");
  const browser = await launchBrowser(), sound = silentMp3();
  try {
    for (const lesson of LESSONS) {
      const id = randomUUID();
      const slides = lesson.slides.map((text) => ({ notes: text, narration: `${lesson.title}. ${text}.`, ready: true }));
      must(await db.storage.from("course_assets").upload(`${family}/presentations/${id}/slides.pdf`, await slidesPdf(browser, lesson), { contentType: "application/pdf" }), "slides");
      for (const { narration } of slides) {
        const key = createHash("sha256").update(narration).digest("hex");
        must(await db.storage.from("audiobooks").upload(`${family}/${id}/${key}.mp3`, sound, { contentType: "audio/mpeg" }), "sound");
      }
      must(await db.from("jobs").insert({ id, family_id: family, type: "presentation.deck", status: "done", payload: {
        title: lesson.title, subjectId: subjects[lesson.subject], topicId: null, driveId: "", slides, state: "ready", published: true, revision: 1, error: "", ...reviewed(lesson, slides) } }), "lesson");
    }
  } finally { await browser.close(); }
}

/** D-265: what the reviewer said: critical remarks on the first maths lesson, small ones on the others. */
function reviewed(lesson, slides) {
  const critical = lesson === LESSONS.find((l) => l.subject === "math");
  const issues = [
    ...(critical ? [{ slide: 2, severity: "critical", where: "narration", problem: "Голос каже «одна третя», а на екрані показано одну четверту.", fix: "Узгодь дріб." }] : []),
    { slide: 1, severity: "minor", where: "screen", problem: "Заголовок довгий, на телефоні переноситься на три рядки.", fix: "Скороти." },
    { slide: slides.length, severity: "minor", where: "picture", problem: "Підпис до малюнка дрібний.", fix: "Збільш." },
  ];
  const slide = (text) => ({ heading: text, takeaway: text, caption: "", photoQuery: "", narration: `${lesson.title}. ${text}.`, visualType: "none", visual: { kind: "none" } });
  const round = { round: 1, stage: "text", issues, summary: critical ? "Урок зрозумілий, але на другому слайді голос і екран розходяться." : "Урок точний і зрозумілий, лишилися дрібниці.", scores: { facts: critical ? 3 : 5, age: 5, safety: 5, clarity: 4, visuals: 4 }, model: "demo", at: new Date().toISOString() };
  return { generated: { href: "", wishes: "", source: "", plan: { slides: lesson.slides.map(slide) } }, gate: { status: "audit", round: 1, rounds: [round] } };
}

/** Signs both demo users in and keeps the cookies as Playwright `storageState` files. */
export async function signIn({ secrets, dir }) {
  for (const role of ["parent", "child"]) {
    const jar = new Map();
    const auth = createServerClient(GATEWAY_URL, secrets.anon, { cookies: { getAll: () => [], setAll: (list) => list.forEach(({ name, value }) => value && jar.set(name, value)) } });
    must(await auth.auth.signInWithPassword({ email: EMAILS[role], password: secrets.userPassword }), `sign in ${role}`);
    const host = new URL(APP_URL).hostname;
    const cookies = [...jar].map(([name, value]) => ({ name, value, domain: host, path: "/", expires: Math.floor(Date.now() / 1000) + 30 * 86400, httpOnly: false, secure: false, sameSite: "Lax" }));
    if (!cookies.length) throw new Error(`sign in ${role}: no session cookie`);
    writeFileSync(path.join(dir, `${role}.json`), JSON.stringify({ cookies, origins: [] }), { mode: 0o600 });
  }
}
