import { z } from "zod";
import { revalidatePath } from "next/cache";
import { MAX_VIDEO_LESSON_BYTES } from "@/lib/upload-limits";
import { NextResponse, type NextRequest } from "next/server";
import { requireParentAccess } from "@/server/auth/guards";
import { forFamily } from "@/server/db/family-scope";
import { replaceVideoLesson, saveVideoLesson } from "@/server/lessons/videoLessons";
import { isSubjectVideoPath, saveSubjectVideo } from "@/server/videos/subject-videos";
import { SUBJECT_VIDEO_ROLES, type SubjectVideoRole } from "@/lib/video-library";

/**
 * S47 video-lesson upload, step 2 of 2 — same shape as
 * `/api/parent/books/upload/complete`: a lightweight JSON request (just the
 * storage path the browser already PUT the file to) that persists the
 * `video_lessons` row.
 */
export const dynamic = "force-dynamic";

interface CompleteBody {
  topicId?: unknown;
  storagePath?: unknown;
  mimeType?: unknown;
  sizeBytes?: unknown;
  replaceVideoId?: unknown;
  subjectId?: unknown;
  role?: unknown;
  title?: unknown;
}

export async function POST(request: NextRequest) {
  const { familyId } = await requireParentAccess();
  const body = (await request.json().catch(() => null)) as CompleteBody | null;
  const topicId = typeof body?.topicId === "string" ? body.topicId : null;
  const storagePath = typeof body?.storagePath === "string" ? body.storagePath : null;
  const mimeType = typeof body?.mimeType === "string" ? body.mimeType : "video/mp4";
  const sizeBytes = typeof body?.sizeBytes === "number" && Number.isFinite(body.sizeBytes) ? body.sizeBytes : 0;
  const replaceVideoId = body?.replaceVideoId;
  if (!topicId && typeof body?.subjectId === "string") return completeSubjectVideo(familyId, body, storagePath, mimeType, sizeBytes);
  if (replaceVideoId !== undefined && !z.string().uuid().safeParse(replaceVideoId).success) return NextResponse.json({ error: "failed" }, { status: 400 });
  // The storage path is namespaced `${familyId}/...` by the init route, so a
  // path belonging to another family can never be completed here either.
  if (!z.string().uuid().safeParse(topicId).success || !storagePath || !topicId || !new RegExp(`^${familyId}/${topicId}-[a-f0-9-]{36}\\.(mp4|webm|mov)$`, "i").test(storagePath)) {
    return NextResponse.json({ error: "failed" }, { status: 400 });
  }

  const { data: topic } = await forFamily(familyId).select("topics", "id, subject_id").eq("id", topicId).maybeSingle<{ id: string; subject_id: string }>();
  if (!topic) return NextResponse.json({ error: "failed" }, { status: 404 });

  try {
    // Verify the object, not just the client's success claim. This is a
    // metadata request; never download hundreds of MB through Vercel.
    const { data: info, error } = await forFamily(familyId).client.storage.from("video_lessons").info(storagePath);
    if (error || !info) return NextResponse.json({ error: "file_missing" }, { status: 400 });
    const actualSize = info.size;
    const actualMime = info.contentType ?? mimeType;
    if (typeof actualSize !== "number" || actualSize <= 0 || actualSize > MAX_VIDEO_LESSON_BYTES || !["video/mp4", "video/webm", "video/quicktime"].includes(actualMime)) return NextResponse.json({ error: "invalid_file" }, { status: 400 });
    if (sizeBytes !== actualSize) return NextResponse.json({ error: "incomplete_file" }, { status: 400 });
    const replacement = typeof replaceVideoId === "string" ? await replaceVideoLesson(familyId, replaceVideoId, topicId, storagePath, actualMime, actualSize) : null;
    const id = replacement?.id ?? await saveVideoLesson(familyId, topicId, topic.subject_id, storagePath, actualMime, actualSize);
    revalidatePath(`/subject/${topic.subject_id}`);
    revalidatePath("/videos");
    revalidatePath("/parent/subjects", "layout");
    revalidatePath("/parent/videos");
    return NextResponse.json({ ok: true, id, ...(replacement ? { cleanupPending: replacement.cleanupPending } : {}) });
  } catch (e) {
    console.error(`video-lesson upload complete failed: ${(e as Error).message}`);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}

/** D-170: a video for the whole subject or course (extra or summary material). */
async function completeSubjectVideo(familyId: string, body: CompleteBody, storagePath: string | null, mimeType: string, sizeBytes: number) {
  const subjectId = String(body.subjectId);
  const role = typeof body.role === "string" && body.role in SUBJECT_VIDEO_ROLES ? body.role as SubjectVideoRole : null;
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
  if (!z.string().uuid().safeParse(subjectId).success || !role || !title || !storagePath || !isSubjectVideoPath(familyId, subjectId, storagePath)) return NextResponse.json({ error: "failed" }, { status: 400 });
  const { data: subject } = await forFamily(familyId).select("subjects", "id").eq("id", subjectId).maybeSingle<{ id: string }>();
  if (!subject) return NextResponse.json({ error: "failed" }, { status: 404 });
  try {
    const { data: info, error } = await forFamily(familyId).client.storage.from("video_lessons").info(storagePath);
    if (error || !info) return NextResponse.json({ error: "file_missing" }, { status: 400 });
    const actualMime = info.contentType ?? mimeType;
    if (typeof info.size !== "number" || info.size <= 0 || info.size > MAX_VIDEO_LESSON_BYTES || !["video/mp4", "video/webm", "video/quicktime"].includes(actualMime)) return NextResponse.json({ error: "invalid_file" }, { status: 400 });
    if (sizeBytes !== info.size) return NextResponse.json({ error: "incomplete_file" }, { status: 400 });
    const id = await saveSubjectVideo(familyId, { subjectId, role, title, storagePath, mimeType: actualMime, sizeBytes: info.size });
    revalidatePath(`/subject/${subjectId}`);
    revalidatePath("/videos");
    revalidatePath("/parent/videos");
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    console.error(`subject video upload complete failed: ${(e as Error).message}`);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
