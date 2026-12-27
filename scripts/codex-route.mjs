import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Runs before Codex. No remote classifier, prompt logging or retries.
export function choose(prompt, allowAstra = false) {
  const text = prompt.normalize("NFKC").trim().toLowerCase();
  if (!text) throw new Error("Потрібен текст завдання у stdin.");
  const complex = /архітектур|міграці|конкурентн|безпек|авторизац|security|architecture|migration|race condition|distributed|інцидент|production incident/u.test(text);
  const code = /код|рефактор|функці|тест|помилк|debug|implement|refactor|fix|review|рев[’']?ю|виправ|розроб|програм|скрипт|перевір|api|sql|deploy/u.test(text);
  const routine = /^(?:будь ласка[, ]+)?(?:переклади|скороти|підсумуй|відформатуй|випиши|класифікуй|translate|summarize|format|extract|classify)(?:\s|:)/u.test(text);
  if (complex && allowAstra) return { model: "gpt-6.3-astra", reason: "complex-opt-in" };
  if (!complex && !code && routine && text.length <= 4000) return { model: "gpt-6.1-terra", reason: "routine" };
  return { model: "gpt-6.2-sol", reason: complex ? "complex-capped" : "standard" };
}

export function run(args, prompt, spawn = spawnSync) {
  if (args.some(x => !["--run", "--allow-astra"].includes(x))) throw new Error("Use --run or --allow-astra. Supply prompt via stdin.");
  const choice = choose(prompt, args.includes("--allow-astra"));
  console.error(JSON.stringify(choice));
  if (!args.includes("--run")) return 0;
  const result = spawn(process.platform === "win32" ? "codex.exe" : "codex",
    ["exec", "--model", choice.model, "-"], { input: prompt, stdio: ["pipe", "inherit", "inherit"], shell: false });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = run(process.argv.slice(2), readFileSync(0, "utf8"));
}
