import { after, NextResponse, type NextRequest } from "next/server";
import { planAnswer } from "@/lib/brainstorm";
import { planRoomOf, reviewPr } from "@/server/brainstorm/pr-review";
import { checkResults } from "@/server/jarvis/handoff";

/**
 * D-178: called by the GitHub Action `.github/workflows/ai-cross-review.yml` when a PR of a plan
 * task is opened or updated. Takes only a PR number; every fact is re-read from GitHub and checked in
 * `reviewPr` (branch of this repo, known plan, once per commit, caps), so it needs no secret.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { pr?: unknown } | null;
  const pr = typeof body?.pr === "number" && Number.isInteger(body.pr) && body.pr > 0 && body.pr < 1e7 ? body.pr : null;
  if (!pr) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  after(async () => {
    // JARVIS M3: the result of a handed-over task shows up for the parent by itself. Free, and separate from the paid review.
    try {
      const plan = await planRoomOf(pr);
      if (plan?.room.handoffs?.length && !plan.room.private && planAnswer(plan.room)?.status === "approved") await checkResults(plan.familyId, plan.room.id);
    } catch (e) { console.error(`handoff result #${pr} failed`, e); }
    try { const r = await reviewPr(pr); console.warn(`pr review #${pr}: ${r.status === "done" ? r.review.verdict : r.reason}`); }
    catch (e) { console.error(`pr review #${pr} failed`, e); }
  });
  return NextResponse.json({ accepted: true }, { status: 202 });
}
