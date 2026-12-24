import { NextResponse } from "next/server";
import { requireLessonAccess } from "@/server/auth/guards";
import { voiceActor, voiceTurn } from "@/server/voice/service";
import { sameOrigin, voiceError } from "@/server/voice/http";
import { voiceTiming } from "@/server/voice/timing";

export const maxDuration = 180;

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "origin" }, { status: 403 });
  const timing = voiceTiming();
  const { familyId } = await timing.measure("auth", () => requireLessonAccess());
  let response: NextResponse;
  try {
    if (Number(request.headers.get("content-length") ?? 0) > 1_100_000) throw new Error("voice_audio");
    const form = await timing.measure("upload", () => request.formData());
    const audio = form.get("audio");
    if (!(audio instanceof File)) throw new Error("voice_audio");
    const actor = await timing.measure("actor", () => voiceActor(familyId));
    const turnId = form.get("turnId");
    response = NextResponse.json(await voiceTurn(actor, String(form.get("id")), audio,
      typeof turnId === "string" ? turnId : undefined, timing));
  } catch (error) { response = voiceError(error); }
  response.headers.set("Server-Timing", timing.header());
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
