import type { PromptContent } from "@/server/ai/types";

/** One prompt asked about several parts of a lesson: what the parts share comes first and is remembered by the provider. */
export const sharedPrompt = (shared: object, own: object): PromptContent =>
  [{ type: "text", text: JSON.stringify(shared), cache_control: { type: "ephemeral" } }, { type: "text", text: JSON.stringify(own) }];

/** The first part alone, the rest together: side by side from the start none finds the shared text remembered yet. */
export async function firstThenRest<P, A>(parts: readonly P[], ask: (part: P) => Promise<A>): Promise<A[]> {
  if (!parts.length) return [];
  const first = await ask(parts[0]!);
  return [first, ...await Promise.all(parts.slice(1).map(ask))];
}
