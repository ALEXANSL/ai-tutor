/* eslint-disable no-console -- a command-line tool */
/**
 * Demo stand for AI developers (docs/demo-stand.md): a private copy of the app on this computer with
 * made-up data and two ready sign-ins (demo parent, demo child). No Google sign-in, no real accounts,
 * no AI keys, no connection to the production database.
 *
 *   npm run demo                                  start everything (Docker needed)
 *   npm run demo:shot -- child /today out.png     screenshot of a page as the demo child or parent
 *   npm run demo:down                             stop and delete everything
 */
import { spawn, execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_URL, EMAILS, GATEWAY_URL, PORTS } from "./config.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const REPO = path.resolve(APP, "..");
const DIR = path.join(APP, ".tmp/demo");
const IMAGES = {
  db: "supabase/postgres:17.6.1.016",
  auth: "supabase/gotrue:v2.180.0",
  rest: "postgrest/postgrest:v13.0.5",
  storage: "supabase/storage-api:v1.28.0",
};
const NET = "ai-tutor-demo";
const name = (service) => `${NET}-${service}`;

const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 });
const quiet = (fn) => { try { return fn(); } catch { return null; } };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(what, check, seconds) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (await Promise.resolve().then(check).catch(() => false)) return;
    await sleep(500);
  }
  throw new Error(`${what} did not start in ${seconds} s`);
}
const answers = (url) => () => fetch(url, { signal: AbortSignal.timeout(60_000) }).then((r) => r.status < 500);

function jwt(role, secret) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({ role, iss: "demo", iat: now, exp: now + 90 * 86400 })}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

function newSecrets() {
  const jwtSecret = randomBytes(32).toString("hex");
  return {
    jwtSecret, dbPassword: randomBytes(16).toString("hex"), userPassword: randomBytes(16).toString("hex"),
    pinPepper: randomBytes(24).toString("hex"), anon: jwt("anon", jwtSecret), service: jwt("service_role", jwtSecret),
  };
}

function sql(query, user = "postgres") {
  return execFileSync("docker", ["exec", "-i", name("db"), "psql", "-U", user, "-h", "127.0.0.1", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"],
    { input: query, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1 << 26 });
}

/** One address for auth, tables and files, like a Supabase project URL. */
function gateway() {
  const routes = [["/auth/v1", PORTS.auth], ["/rest/v1", PORTS.rest], ["/storage/v1", PORTS.storage]];
  createServer((req, res) => {
    const route = routes.find(([prefix]) => req.url === prefix || req.url.startsWith(`${prefix}/`) || req.url.startsWith(`${prefix}?`));
    if (!route) return res.writeHead(404).end();
    const upstream = httpRequest({ host: "127.0.0.1", port: route[1], method: req.method, path: req.url.slice(route[0].length) || "/", headers: req.headers },
      (answer) => { res.writeHead(answer.statusCode, answer.headers); answer.pipe(res); });
    upstream.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(upstream);
  }).listen(PORTS.gateway, "127.0.0.1");
}

/** Every key the app knows is blanked, so a developer's own .env.local can never leak into the stand. */
function appEnv(secrets) {
  const known = readFileSync(path.join(APP, ".env.example"), "utf8").match(/^[A-Z][A-Z0-9_]+(?==)/gm) ?? [];
  const server = readFileSync(path.join(APP, "src/server/env.ts"), "utf8").match(/"[A-Z][A-Z0-9]+_[A-Z0-9_]+"/g) ?? [];
  const blank = Object.fromEntries([...known, ...server.map((key) => key.slice(1, -1))].map((key) => [key, ""]));
  return {
    ...process.env, ...blank, AGENT_LAB_DEMO: "1",
    NEXT_PUBLIC_SUPABASE_URL: GATEWAY_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: secrets.anon, SUPABASE_SERVICE_ROLE_KEY: secrets.service,
    ALLOWLIST_PARENT_EMAILS: EMAILS.parent, ALLOWLIST_CHILD_EMAILS: EMAILS.child,
    PIN_PEPPER: secrets.pinPepper, CRON_SECRET: randomBytes(24).toString("hex"), APP_BASE_URL: APP_URL, NEXT_TELEMETRY_DISABLED: "1",
  };
}

function background(label, command, args, env) {
  const log = openSync(path.join(DIR, `${label}.log`), "w");
  const child = spawn(command, args, { cwd: APP, env, detached: true, stdio: ["ignore", log, log] });
  child.unref();
  writeFileSync(path.join(DIR, `${label}.pid`), String(child.pid));
}

function down() {
  for (const label of ["app", "gateway"]) {
    const file = path.join(DIR, `${label}.pid`);
    if (existsSync(file)) quiet(() => process.kill(-Number(readFileSync(file, "utf8")), "SIGTERM"));
  }
  for (const service of Object.keys(IMAGES)) quiet(() => docker("rm", "-f", "-v", name(service)));
  quiet(() => docker("network", "rm", NET));
  rmSync(DIR, { recursive: true, force: true });
}

async function up() {
  if (!quiet(() => docker("info"))) throw new Error("Docker is not running. In a cloud container start it with: (dockerd >/tmp/dockerd.log 2>&1 &)");
  down();
  mkdirSync(DIR, { recursive: true });
  const secrets = newSecrets();
  writeFileSync(path.join(DIR, "secrets.json"), JSON.stringify(secrets), { mode: 0o600 });
  const run = (service, port, inner, env, ...args) => docker("run", "-d", "--name", name(service), "--network", NET, "-p", `127.0.0.1:${port}:${inner}`,
    ...Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]), IMAGES[service], ...args);
  const dbUrl = (user) => `postgres://${user}:${secrets.dbPassword}@${name("db")}:5432/postgres`;

  console.log("1/5 database");
  docker("network", "create", NET);
  run("db", PORTS.db, 5432, { POSTGRES_PASSWORD: secrets.dbPassword });
  // The image restarts Postgres once while it prepares itself: the role made last means it is ready.
  await waitFor("The database", () => sql("select 1 from pg_roles where rolname = 'supabase_storage_admin'", "supabase_admin").trim() === "1", 90);
  sql(["authenticator", "supabase_auth_admin", "supabase_storage_admin", "postgres"].map((role) => `alter role ${role} with password '${secrets.dbPassword}';`).join("\n"), "supabase_admin");

  console.log("2/5 sign-in and files");
  run("auth", PORTS.auth, 9999, {
    GOTRUE_API_HOST: "0.0.0.0", GOTRUE_API_PORT: 9999, API_EXTERNAL_URL: `${GATEWAY_URL}/auth/v1`, GOTRUE_SITE_URL: APP_URL,
    GOTRUE_DB_DRIVER: "postgres", GOTRUE_DB_DATABASE_URL: `${dbUrl("supabase_auth_admin")}?search_path=auth`,
    GOTRUE_JWT_SECRET: secrets.jwtSecret, GOTRUE_JWT_EXP: 86400, GOTRUE_JWT_AUD: "authenticated", GOTRUE_JWT_DEFAULT_GROUP_NAME: "authenticated",
    GOTRUE_JWT_ADMIN_ROLES: "service_role", GOTRUE_DISABLE_SIGNUP: "true", GOTRUE_EXTERNAL_EMAIL_ENABLED: "true", GOTRUE_MAILER_AUTOCONFIRM: "true",
  });
  run("storage", PORTS.storage, 5000, {
    ANON_KEY: secrets.anon, SERVICE_KEY: secrets.service, AUTH_JWT_SECRET: secrets.jwtSecret, PGRST_JWT_SECRET: secrets.jwtSecret,
    DATABASE_URL: dbUrl("supabase_storage_admin"), POSTGREST_URL: `http://${name("rest")}:3000`, STORAGE_BACKEND: "file", FILE_STORAGE_BACKEND_PATH: "/tmp/storage",
    FILE_SIZE_LIMIT: 2147483648, TENANT_ID: "demo", REGION: "demo", GLOBAL_S3_BUCKET: "demo", ENABLE_IMAGE_TRANSFORMATION: "false",
  });
  await Promise.all([
    waitFor("Sign-in", answers(`http://127.0.0.1:${PORTS.auth}/health`), 60),
    waitFor("File storage", answers(`http://127.0.0.1:${PORTS.storage}/status`), 60),
  ]);

  console.log("3/5 tables");
  const migrations = path.join(REPO, "supabase/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    try { sql(readFileSync(path.join(migrations, file), "utf8")); } catch (error) { throw new Error(`${file}: ${String(error.stderr ?? error).slice(0, 600)}`); }
  }
  // The production database calls the live site on a timer; the stand must never do that.
  sql("do $$ begin if to_regclass('cron.job') is not null then delete from cron.job; end if; end $$;", "supabase_admin");
  run("rest", PORTS.rest, 3000, { PGRST_DB_URI: dbUrl("authenticator"), PGRST_DB_SCHEMAS: "public", PGRST_DB_EXTRA_SEARCH_PATH: "public,extensions", PGRST_DB_ANON_ROLE: "anon", PGRST_JWT_SECRET: secrets.jwtSecret });
  await waitFor("The tables API", answers(`http://127.0.0.1:${PORTS.rest}/`), 60);
  background("gateway", process.execPath, [fileURLToPath(import.meta.url), "gateway"], process.env);
  await waitFor("The gateway", answers(`${GATEWAY_URL}/auth/v1/health`), 20);

  console.log("4/5 made-up family and lessons");
  const { seed, signIn } = await import("./seed.mjs");
  await seed({ secrets, dir: DIR });

  console.log("5/5 app");
  background("app", path.join(APP, "node_modules/.bin/next"), ["dev", "--webpack", "-H", "127.0.0.1", "-p", String(PORTS.app)], appEnv(secrets));
  await waitFor("The app", answers(`${APP_URL}/login`), 120);
  await signIn({ secrets, dir: DIR });
  console.log(`\nReady: ${APP_URL}\nPlaywright sign-ins (storageState): app/.tmp/demo/parent.json, app/.tmp/demo/child.json\nScreenshot: npm run demo:shot -- child /today today.png`);
}

async function shot([role, page, file = "demo.png", size = "1280x800"]) {
  if (!EMAILS[role] || !page?.startsWith("/")) throw new Error("Usage: npm run demo:shot -- <parent|child> </path> [file.png] [1280x800]");
  if (!existsSync(path.join(DIR, `${role}.json`))) throw new Error("The stand is not running: npm run demo");
  const [width, height] = size.split("x").map(Number);
  const { launchBrowser } = await import("./seed.mjs");
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ storageState: path.join(DIR, `${role}.json`), viewport: { width, height }, deviceScaleFactor: 2 });
    const tab = await context.newPage();
    const answer = await tab.goto(`${APP_URL}${page}`, { waitUntil: "networkidle", timeout: 90_000 });
    await tab.screenshot({ path: file, fullPage: true });
    console.log(`${answer?.status()} ${new URL(tab.url()).pathname} -> ${file}`);
  } finally { await browser.close(); }
}

const [command, ...args] = process.argv.slice(2);
const commands = { up, down, gateway, shot: () => shot(args) };
if (!commands[command]) { console.error("Commands: up, down, shot"); process.exit(1); }
try { await commands[command](); } catch (error) { console.error(error instanceof Error ? error.message : error); process.exit(1); }
