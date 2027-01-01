import type { PromptContent } from "@/server/ai/types";

/** One prompt asked about several parts of a lesson: what the parts share comes first and is remembered by the provider. */
export const sharedPrompt = (shared: object, own: object): PromptContent =>
  [{ type: "text", text: JSON.stringify(shared), cache_control: { type: "ephemeral" } }, { type: "text", text: JSON.stringify(own) }];
