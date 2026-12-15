"use client";

/**
 * Alex 2026-12-15 («зависло завантаження відео з комп'ютера»): a 250 MB episode went up for ~3 minutes
 * behind a still «Завантажую…», with no way to tell a slow upload from a stuck one. This sends the file to
 * the same signed Storage address as `storage.uploadToSignedUrl()` (same form body and headers) but through
 * XMLHttpRequest, which reports how many bytes have left the computer, and gives up when nothing moves for
 * `stallMs`, so a dead connection ends in a clear «спробуй ще раз» instead of an endless wait.
 */
export interface UploadProgress { loaded: number; total: number }

export class UploadStalledError extends Error {
  constructor() { super("Завантаження зупинилося: інтернет не передає файл. Перевір з’єднання й спробуй ще раз."); }
}

export function signedUploadUrl(base: string, bucket: string, path: string, token: string) {
  const clean = path.replace(/^\/|\/$/g, "").replace(/\/+/g, "/");
  const url = new URL(`${base.replace(/\/$/, "")}/storage/v1/object/upload/sign/${bucket}/${clean}`);
  url.searchParams.set("token", token);
  return url.toString();
}

export function uploadToSignedUrlWithProgress(opts: {
  bucket: string; path: string; token: string; file: File; cacheControl?: string;
  onProgress?: (p: UploadProgress) => void; stallMs?: number;
}): Promise<void> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!base || !anonKey) return Promise.reject(new Error("Сховище недоступне. Онови сторінку."));
  const stallMs = opts.stallMs ?? 90_000;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sent = false;
    const arm = () => {
      clearTimeout(timer);
      // After the last byte the server still stores the file: wait longer there, it is not a stall.
      timer = setTimeout(() => { xhr.abort(); reject(new UploadStalledError()); }, sent ? stallMs * 3 : stallMs);
    };
    xhr.open("PUT", signedUploadUrl(base, opts.bucket, opts.path, opts.token));
    xhr.setRequestHeader("apikey", anonKey);
    xhr.setRequestHeader("authorization", `Bearer ${anonKey}`);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = e => {
      const total = e.lengthComputable ? e.total : opts.file.size;
      sent = e.loaded >= total;
      opts.onProgress?.({ loaded: Math.min(e.loaded, total), total });
      arm();
    };
    xhr.onload = () => {
      clearTimeout(timer);
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`upload failed: ${xhr.status}`));
    };
    xhr.onerror = () => { clearTimeout(timer); reject(new Error("upload failed: network")); };
    const body = new FormData();
    body.append("cacheControl", opts.cacheControl ?? "3600");
    body.append("", opts.file);
    arm();
    xhr.send(body);
  });
}

/** «45% · 112 з 250 МБ» */
export function progressLabel(p: UploadProgress) {
  const mb = (n: number) => Math.round(n / 1024 / 1024);
  return `${p.total ? Math.floor((p.loaded / p.total) * 100) : 0}% · ${mb(p.loaded)} з ${mb(p.total)} МБ`;
}

/** While a file is going up, closing or reloading the tab asks first (that would cut the upload). */
export function guardUnload(): () => void {
  const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
  window.addEventListener("beforeunload", onBeforeUnload);
  return () => window.removeEventListener("beforeunload", onBeforeUnload);
}
