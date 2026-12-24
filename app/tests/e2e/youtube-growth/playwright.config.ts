import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import { APP_URL } from "../../../scripts/demo/config.mjs";

/**
 * YTGC T24: the growth center on the demo stand, with a real sign-in, database and server.
 * First `npm run demo`, then `npm run test:growth`. Google is not there on purpose, everything is made up.
 */
const CHROMIUM = "/opt/pw-browsers/chromium";
export default defineConfig({
  testDir: ".", workers: 1, retries: 0, timeout: 90_000, reporter: [["list"]],
  use: { baseURL: APP_URL, locale: "uk-UA", trace: "retain-on-failure", launchOptions: { executablePath: existsSync(CHROMIUM) ? CHROMIUM : undefined } },
});
