import "server-only";
import { registerDeckJobs } from "../decks/workflow";
import { registerAuditJobs } from "../decks/audit";
import { after } from "next/server";
import { registerAll } from "@/modules";
import { registerManualBatchJobs } from "../ingest/manual-batch-pipeline";
import { registerIngestJobs } from "../ingest/pipeline";
import { registerLibraryWarmJobs } from "../lessons/warmup";
import { registerUnifiedImportJobs } from "../lessons/unifiedImportLifecycle";
import { registerNotifyJobs } from "../notify/jobs";
import { runJobs } from "./runner";
import { registerStudioImageJobs } from "../studio/image-generation";
import { registerStudioJobs } from "../studio/workflow";
import { registerCourseChoiceJob } from "../youtube-growth/promo/courses";
import { registerPromoJobs } from "../youtube-growth/promo/team";
import { registerScenarioJobs } from "../scenarios/service";

/** Composition root for background work: registries + job handlers. */
export function ensureJobHandlers(): void {
  registerAll();
  registerDeckJobs();
  registerAuditJobs(); // D-265: the check of a ready lesson, nothing on it changes.
  registerIngestJobs();
  registerManualBatchJobs(); // ADR-031 §3: `ingest.manual_batch_preview`/`ingest.manual_batch_commit`.
  registerNotifyJobs();
  registerLibraryWarmJobs(); // ADR-023: `library.warm_topic`.
  registerUnifiedImportJobs();
  registerStudioJobs();
  registerStudioImageJobs();
  registerScenarioJobs(); // D-169: Майстерня сценаріїв writes plans and scripts in the background.
  registerPromoJobs(); // D-262: the marketing team of the YouTube growth center.
  registerCourseChoiceJob(); // D-263: the same team chooses the next adult course.
}

/**
 * Runs pending jobs after the response is sent (Next.js `after`, within the
 * function's max duration). Safe to call often: jobs are claimed with SKIP LOCKED.
 */
export function kickJobs(budgetMs = 240_000): void {
  ensureJobHandlers();
  after(async () => {
    try {
      await runJobs({ budgetMs });
    } catch (e) {
      console.error(`background jobs failed: ${(e as Error).message}`);
    }
  });
}
