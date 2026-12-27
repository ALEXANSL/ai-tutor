import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  // The service worker is only built for production; dev stays uncached.
  disable: process.env.NODE_ENV === "development",
  // Do not reload automatically: the child may be in the middle of a step.
  reloadOnOnline: false,
  additionalPrecacheEntries: [{ url: "/offline", revision: "s0-1" }],
});

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // A single document survives Next client navigation. Per-route microphone
  // denials persist after navigating from /today or /login to a voice lesson.
  // Allow only this origin; recording still needs an explicit tap + browser consent.
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
];

const nextConfig: NextConfig = {
  experimental: { agentUpgrade: false, serverActions: { bodySizeLimit: "4mb" } },
  reactStrictMode: true,
  poweredByHeader: false,
  // `next dev` must not write its own AGENTS.md / CLAUDE.md into the repository.
  agentRules: false,
  // Native argon2 binding must stay a server-side external module. `unpdf`/`pdfjs-dist`
  // must stay external too: unpdf resolves its cMap/standard-font data files via
  // `import.meta.resolve("pdfjs-dist/package.json")` at runtime (see extract-pdf.ts) — if
  // webpack bundles it, that resolve breaks silently (caught) and PDF text extraction loses
  // CMap support for embedded CID/subset fonts, which is exactly the bug this avoids (root
  // cause: PDF ingest support ticket 2026-09-28, "AI_for_Teenagers.pdf" misflagged as a scan).
  serverExternalPackages: ["@node-rs/argon2", "unpdf", "pdfjs-dist", "opentype.js", "ffmpeg-static", "@napi-rs/canvas", "mathjax-full"],
  // Prompt files are read at runtime on the server (Alex edits them as text). pdfjs-dist's
  // cmaps/standard_fonts are data files read at runtime by pdf.js (not `require`d/`import`ed),
  // so Next's file tracer would otherwise drop them from the deployed build.
  outputFileTracingIncludes: {
    "/**": ["./prompts/**/*", "./assets/fonts/**/*", "./assets/covers/**/*", "./node_modules/pdfjs-dist/cmaps/**/*", "./node_modules/pdfjs-dist/standard_fonts/**/*"],
    // ADR-049: ffmpeg + canvas (~110 MB) only where deck jobs are driven, not in every function.
    "/api/library/preview/**/*": ["./node_modules/@napi-rs/canvas*/**/*", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
    "/api/queue/presentation-narration": ["./node_modules/ffmpeg-static/ffmpeg", "./node_modules/@napi-rs/**/*", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
    // D-250: the weekly news video (presenter clips, music bed, ffmpeg with libass, canvas).
    "/api/queue/news-reel": ["./node_modules/ffmpeg-static/ffmpeg", "./node_modules/@napi-rs/**/*", "./assets/news/**/*"],
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
    ];
  },
};

export default withSerwist(nextConfig);
