import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { DECK_TYPE, getDeck } from "@/server/decks/store";
import { deckProgressView } from "@/lib/deck-progress";
import { studioDeckId } from "@/server/decks/lesson-deck";
import { studioDashboard, type DeckCourseLink, type DashboardDeckRow, type DashboardProjectRow, type StudioDashboard } from "@/lib/studio-dashboard";
import { STUDIO_PROJECT } from "./store";

const READ = 300;
/** Full deck payloads are read only for presentations in progress, a handful at a time. */
const PROGRESS_READS = 12;

const projectColumns = "id,updated_at,title:payload->plan->>title,requestTitle:payload->request->>title,subjectId:payload->request->>subjectId,subjectName:payload->>subjectName,"
  + "state:payload->>state,phase:payload->>phase,cursor:payload->>cursor,lessonCount:payload->request->>lessonCount,output:payload->request->>output,publication:payload->publication->>subjectId,"
  + "error:payload->>error,code:payload->failureDiagnostic->>code,recoveries:payload->autoRecovery->>count,audience:payload->request->>audience";
// D-191: deck lists read the small `deck_card` summary, never the 100–230 KB deck payload.
const deckColumns = "id,updated_at,title:deck_card->>title,subjectId:deck_card->>subjectId,state:deck_card->>state,published:deck_card->>published,video:deck_card->video->>state,digest:deck_card->>digestTitle,error:deck_card->>error,"
  + "youtube:deck_card->youtube->>state,youtubeVideo:deck_card->youtube->>videoId";

/** D-189: «Огляд» of the Майстерня — what is being prepared, what is ready, what needs the parent. */
export async function readStudioDashboard(familyId: string, { progress: withProgress = true } = {}): Promise<StudioDashboard> {
  const scope = forFamily(familyId);
  const [projects, decks, subjects] = await Promise.all([
    scope.select("jobs", projectColumns).eq("type", STUDIO_PROJECT).eq("payload->>version", "1").order("updated_at", { ascending: false }).limit(READ).returns<(DashboardProjectRow & { audience: string | null })[]>(),
    scope.select("jobs", deckColumns).eq("type", DECK_TYPE).order("updated_at", { ascending: false }).limit(READ).returns<(DashboardDeckRow & { digest: string | null })[]>(),
    scope.select("subjects", "id,name:name_uk").returns<{ id: string; name: string }[]>(),
  ]);
  if (projects.error || decks.error) throw new Error("Не вдалося завантажити огляд Майстерні.");
  const deckRows = (decks.data ?? []).filter(row => !row.digest);
  const working = !withProgress ? [] : deckRows.filter(row => row.state === "processing" || (row.state === "ready" && row.video === "pending")).slice(0, PROGRESS_READS);
  const progress = new Map((await Promise.all(working.map(async row => {
    const deck = await getDeck(familyId, row.id).catch(() => undefined);
    return deck ? [row.id, deckProgressView(deck)] as const : null;
  }))).filter(item => item !== null));
  // D-225: module decks of a course carry no link back to it; their ids are derived from the course id.
  const deckCourses = new Map<string, DeckCourseLink>();
  for (const row of projects.data ?? []) {
    const modules = Number(row.lessonCount) || 0;
    const adult = row.audience === "adult";
    if (row.output !== "presentation" || (modules < 2 && !adult)) continue;
    const title = (row.title || row.requestTitle || "Курс").trim();
    for (let index = 0; index < Math.max(1, modules); index += 1) deckCourses.set(studioDeckId(familyId, row.id, index), { projectId: row.id, title, adult });
  }
  return studioDashboard(projects.data ?? [], deckRows, new Map((subjects.data ?? []).map(item => [item.id, item.name])), progress, deckCourses);
}
