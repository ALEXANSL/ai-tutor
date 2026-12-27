"use server";

import { requireParentAccess } from "@/server/auth/guards";
import { rememberFor } from "@/server/jarvis/recall";
import { excerpt } from "@/lib/brainstorm-search";
import { decisionQuestion, type DecisionMemoryResult } from "@/lib/mia-decision-memory";

/** Read only, using the existing family's shared memory. Never create a discussion or call a provider. */
export async function readMiaDecisions(question: string): Promise<DecisionMemoryResult> {
  const { familyId, via } = await requireParentAccess();
  const query = via === "account" && typeof question === "string" ? decisionQuestion(question, "") : undefined;
  if (!query) return { status: "unavailable" };
  try {
    const found = await rememberFor(familyId, query);
    return { status: "ok", found: found.slice(0, 5).map(f => ({ ...f, title: excerpt(f.title, "", 120), text: excerpt(f.text, query, 400) })) };
  } catch { return { status: "unavailable" }; }
}
