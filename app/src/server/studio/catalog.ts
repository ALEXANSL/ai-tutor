import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { studioPublicationVisible, studioStateLabels, type StudioProject, type StudioState } from "@/lib/studio";
import { STUDIO_PROJECT } from "./store";

const PAGE_SIZE = 50;
const READ_BATCH = 200;
export interface StudioCatalogItem {
  id: string; revision: number; title: string; subjectId: string | null; subjectName: string | null;
  state: StudioState; published: boolean; visible: boolean; lessonCount: number; spentUsd: number; createdAt: string;
  format: "presentation" | "practice" | "combo" | "text";
}
export interface StudioCatalogTopic {
  key: string;
  primary: StudioCatalogItem;
  versions: StudioCatalogItem[];
}

interface Row {
  id: string; created_at: string; revision: string; title: string | null; requestTitle: string;
  subjectId: string | null; subjectName: string | null; state: StudioState;
  publication: StudioProject["publication"]; childAccess: StudioProject["childAccess"];
  publicationRevision: string | boolean | null; lessonCount: string; spentUsd: string;
  output: StudioProject["request"]["output"]; narratedDeck: string | boolean | null;
}
const columns = "id,created_at,revision:payload->>revision,title:payload->plan->>title,requestTitle:payload->request->>title,subjectId:payload->request->>subjectId,subjectName:payload->>subjectName,state:payload->>state,publication:payload->publication,childAccess:payload->>childAccess,publicationRevision:payload->>publicationRevision,lessonCount:payload->request->>lessonCount,spentUsd:payload->>spentUsd,output:payload->request->>output,narratedDeck:payload->request->>narratedDeck";

const normalizedTitle = (title: string) => title.normalize("NFC").trim().replace(/[’ʼ']/gu, "’").replace(/\s+/gu, " ").toLocaleLowerCase("uk-UA");

export async function studioCatalog(familyId: string, options: { q: string; subject: string; page: number }) {
  const scope = forFamily(familyId);
  const page = Math.max(0, Math.min(10000, Math.floor(options.page) || 0));
  const term = normalizedTitle(options.q.slice(0, 120));
  async function readProjects() {
    const rows = new Map<string, Row>();
    // Group before paginating: old versions can sit well past the first page.
    for (let offset = 0; ; offset += READ_BATCH) {
      let query = scope.select("jobs", columns).eq("type", STUDIO_PROJECT).eq("payload->>version", "1");
      if (options.subject === "standalone") query = query.is("payload->request->>subjectId", null);
      else if (/^[a-f0-9-]{36}$/i.test(options.subject)) query = query.eq("payload->request->>subjectId", options.subject);
      const { data, error } = await query.order("created_at", { ascending: false }).order("id")
        .range(offset, offset + READ_BATCH - 1).returns<Row[]>();
      if (error) throw new Error("Не вдалося завантажити каталог майстерні.");
      for (const row of data ?? []) if (!rows.has(row.id)) rows.set(row.id, row);
      if ((data?.length ?? 0) < READ_BATCH) return [...rows.values()];
    }
  }

  const [rows, subjects, family] = await Promise.all([
    readProjects(),
    scope.select("subjects", "id,name:name_uk").order("sort_order").returns<{ id: string; name: string }[]>(),
    scope.select("families", "timezone").maybeSingle<{ timezone: string }>(),
  ]);
  if (subjects.error) throw new Error("Не вдалося завантажити каталог майстерні.");
  const names = new Map((subjects.data ?? []).map(item => [item.id, item.name]));
  const groups = new Map<string, StudioCatalogItem[]>();
  const matches = new Set<string>();
  for (const row of rows) {
    const title = row.title || row.requestTitle;
    const item: StudioCatalogItem = {
      id: row.id, revision: Number(row.revision), title, subjectId: row.subjectId,
      subjectName: row.subjectId ? names.get(row.subjectId) ?? row.subjectName : null,
      state: Object.hasOwn(studioStateLabels, row.state) ? row.state : "failed", published: !!row.publication,
      visible: studioPublicationVisible({ ...row, publicationRevision: row.publicationRevision === true || row.publicationRevision === "true" }),
      lessonCount: Number(row.lessonCount) || 0, spentUsd: Number(row.spentUsd) || 0, createdAt: row.created_at,
      format: row.output ?? (row.narratedDeck === true || row.narratedDeck === "true" ? "combo" : "text"),
    };
    const key = JSON.stringify([row.subjectId, normalizedTitle(title)]);
    if (!term || normalizedTitle(title).includes(term) || normalizedTitle(row.requestTitle).includes(term)) matches.add(key);
    const versions = groups.get(key);
    if (versions) versions.push(item);
    else groups.set(key, [item]);
  }
  const items: StudioCatalogTopic[] = [...groups].filter(([key]) => matches.has(key)).slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(([key, versions]) => ({
    key,
    versions,
    primary: versions.find(item => item.visible) ?? versions.find(item => item.published || item.state === "ready") ?? versions[0]!,
  }));
  return { items, subjects: subjects.data ?? [], hasMore: matches.size > (page + 1) * PAGE_SIZE, page, timeZone: family.data?.timezone ?? "UTC" };
}
