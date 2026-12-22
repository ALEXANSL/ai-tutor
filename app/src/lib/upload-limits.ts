/**
 * Shared with both the client (`UploadBookButton`, instant feedback) and the
 * server (`server/drive/upload.ts`, the limit that actually matters) so the
 * two never drift apart (ADR-024 §6). Plain constant, no secrets — safe in
 * the client bundle.
 */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

/**
 * S34: the course-package zip goes to Supabase Storage (not Drive), whose
 * `course_import_staging` bucket's own `file_size_limit` (migration
 * 20261016100000) is the real ceiling — this constant mirrors it for
 * instant client-side feedback, same pattern as `MAX_UPLOAD_BYTES` above.
 */
export const SMALL_COURSE_ZIP_BYTES = 512 * 1024;
export const MAX_COURSE_ZIP_BYTES = 300 * 1024 * 1024;

/**
 * S47: the video-lesson file itself goes to Supabase Storage (same signed-
 * upload-URL pattern as the course zip above), whose `video_lessons`
 * bucket's own `file_size_limit` (migration 20261222190000: 2 GB, D-254) is the real
 * ceiling — this constant mirrors it for instant client-side feedback.
 */
export const MAX_VIDEO_LESSON_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_VIDEO_LESSON_LABEL = "2 ГБ";
