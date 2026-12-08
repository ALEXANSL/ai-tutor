import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const sections: Record<string, Record<string, string>> = {};

/** One `## name` section of a prompts/*.md file (Alex edits the files as text). */
export function promptSection(file: string, name: string) {
  sections[file] ??= Object.fromEntries(readFileSync(join(process.cwd(), "prompts", file), "utf8").split(/^## /m).slice(1).map(part => {
    const newline = part.indexOf("\n");
    return [part.slice(0, newline).trim(), part.slice(newline + 1).trim()];
  }));
  const own = sections[file]![name];
  if (!own) throw new Error(`prompts/${file} has no "${name}" section.`);
  return own;
}
