import "server-only";

// Internal read model. Scope and grants must come from the server, never a request body.
// Each grant pins one fragment to the current version of its source in this case.
type Scope = { familyId: string; ownerId: string; projectId: string; caseId: string };
type Source = { roomId: string; fragmentId: string; sourceVersion: number };
export type MemoryAccess = Scope & {
  role: "parent" | "child" | "agent";
  privateMode: boolean;
  grants: readonly Source[];
  // Trusted current revisions, including withdrawn items, before source filtering.
  // Never reconstruct these from the visible subset of an incomplete history.
  revisions: ReadonlyMap<string, number>;
};
export type MemoryRecord = Scope & Source & {
  itemId: string;
  revision: number;
  kind: "decision" | "approval" | "question" | "proposal";
  author: "owner" | "agent";
  channel: "text" | "voice";
  final: boolean;
  state: "current" | "withdrawn";
  at: string;
  text: string;
};

const validId = (s: string) => typeof s === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const normalize = (text: string) => text.normalize("NFC").toLocaleLowerCase("uk-UA").trim();
const key = (s: Source) => JSON.stringify([s.roomId, s.fragmentId, s.sourceVersion]);
const evidence = (row: MemoryRecord) => ({
  itemId: row.itemId, revision: row.revision, kind: row.kind, author: row.author,
  at: row.at, text: row.text, roomId: row.roomId, fragmentId: row.fragmentId,
  sourceVersion: row.sourceVersion,
});
type Evidence = ReturnType<typeof evidence>;

export function readMemory(access: MemoryAccess, rows: readonly MemoryRecord[], query = "") {
  const items: Evidence[] = [];
  const approvals: Evidence[] = [];
  const conflicts: string[] = [];
  const result = { items, approvals, conflicts };
  if (access.role !== "parent" || access.privateMode !== false ||
      ![access.familyId, access.ownerId, access.projectId, access.caseId].every(validId)) return result;

  const allowed = new Set(access.grants.filter(g =>
    validId(g.roomId) && validId(g.fragmentId) && positive(g.sourceVersion)).map(key));
  const latest = new Map<string, MemoryRecord>();
  const ambiguous = new Set<string>();
  for (const row of rows) {
    if (row.familyId !== access.familyId || row.ownerId !== access.ownerId ||
        row.projectId !== access.projectId || row.caseId !== access.caseId ||
        row.final !== true || !validId(row.itemId) || !positive(row.revision) ||
        access.revisions.get(row.itemId) !== row.revision || !allowed.has(key(row))) continue;
    // An agent may propose a change but cannot replace or revoke an owner's decision.
    if (row.author !== "owner" && row.kind === "decision") continue;
    const old = latest.get(row.itemId);
    if (old && old.author === "owner" && row.author !== "owner") continue;
    if (!old || (old.author !== "owner" && row.author === "owner")) {
      latest.set(row.itemId, row);
      ambiguous.delete(row.itemId);
    } else if (old.state !== row.state || JSON.stringify(evidence(old)) !== JSON.stringify(evidence(row))) {
      ambiguous.add(row.itemId);
    }
  }
  // Filter only after resolving revisions, so a search cannot resurrect old content.
  const needle = normalize(query);
  for (const row of latest.values()) {
    if (ambiguous.has(row.itemId)) {
      conflicts.push(row.itemId);
      continue;
    }
    if (row.state !== "current" || !row.text.trim() || !Number.isFinite(Date.parse(row.at))) continue;
    const entry = evidence(row);
    if (row.kind === "approval") approvals.push(entry);
    if (!needle || normalize(row.text).includes(needle) || normalize(row.itemId) === needle) items.push(entry);
  }
  const newest = (a: Evidence, b: Evidence) => Date.parse(b.at) - Date.parse(a.at) || a.itemId.localeCompare(b.itemId);
  items.sort(newest);
  approvals.sort(newest);
  conflicts.sort();
  return result;
}
