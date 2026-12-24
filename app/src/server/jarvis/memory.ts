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
  // The owner's own latest revision, for every item the owner has ever written (withdrawn ones too).
  // An agent's later revision sits next to it and never replaces it.
  ownerRevisions: ReadonlyMap<string, number>;
};
export type ApprovalStatus = "pending" | "approved" | "returned" | "deferred";
export type MemoryRecord = Scope & Source & {
  itemId: string;
  revision: number;
  kind: "decision" | "approval" | "question" | "proposal";
  // Required for an approval: agents only ask ("pending"), only the owner answers.
  approval?: ApprovalStatus;
  author: "owner" | "agent";
  channel: "text" | "voice";
  final: boolean;
  state: "current" | "withdrawn";
  at: string;
  text: string;
};

const validId = (s: string) => typeof s === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const normalize = (text: string) => text.normalize("NFC").replace(/[ʼ’‘`´]/g, "'").toLocaleLowerCase("uk-UA").trim();
const key = (s: Source) => JSON.stringify([s.roomId, s.fragmentId, s.sourceVersion]);
const evidence = (row: MemoryRecord) => ({
  itemId: row.itemId, revision: row.revision, kind: row.kind, author: row.author,
  at: row.at, text: row.text, roomId: row.roomId, fragmentId: row.fragmentId,
  sourceVersion: row.sourceVersion, approval: row.kind === "approval" ? row.approval ?? null : null,
});
type Evidence = ReturnType<typeof evidence>;
// The same instant written in another format is not a conflict.
const fingerprint = (row: MemoryRecord) => JSON.stringify([row.state, { ...evidence(row), at: Date.parse(row.at) }]);

function readable(row: MemoryRecord) {
  if (row.state === "withdrawn") return true;
  if (!row.text.trim() || !Number.isFinite(Date.parse(row.at))) return false;
  if (row.kind === "decision") return row.author === "owner";
  if (row.kind !== "approval") return true;
  return row.author === "owner" ? ["approved", "returned", "deferred"].includes(row.approval ?? "") : row.approval === "pending";
}

export type MemoryResult = {
  // "denied" and "private" are never the same as an empty case.
  status: "ready" | "private" | "denied";
  items: Evidence[];
  approvals: Evidence[];
  conflicts: string[];
  // Items of this case that exist but cannot be shown now. A count only: no names, no text.
  unavailable: number;
};

export function readMemory(access: MemoryAccess, rows: readonly MemoryRecord[], query = ""): MemoryResult {
  const items: Evidence[] = [];
  const approvals: Evidence[] = [];
  const conflicts: string[] = [];
  const blank = { items, approvals, conflicts, unavailable: 0 };
  if (access.role !== "parent" || ![access.familyId, access.ownerId, access.projectId, access.caseId].every(validId)) {
    return { ...blank, status: "denied" };
  }
  if (access.privateMode !== false) return { ...blank, status: "private" };

  const allowed = new Set(access.grants.filter(g =>
    validId(g.roomId) && validId(g.fragmentId) && positive(g.sourceVersion)).map(key));
  const byItem = new Map<string, MemoryRecord[]>();
  for (const row of rows) {
    if (row.familyId !== access.familyId || row.ownerId !== access.ownerId ||
        row.projectId !== access.projectId || row.caseId !== access.caseId ||
        row.final !== true || !allowed.has(key(row))) continue;
    byItem.set(row.itemId, [...(byItem.get(row.itemId) ?? []), row]);
  }

  // Filter by text only after resolving revisions, so a search cannot resurrect old content.
  const needle = normalize(query);
  let unavailable = 0;
  for (const itemId of new Set([...access.revisions.keys(), ...access.ownerRevisions.keys()])) {
    const latest = access.revisions.get(itemId) ?? 0;
    const owner = access.ownerRevisions.get(itemId);
    const wanted: { author: MemoryRecord["author"]; revision: number }[] = [];
    if (owner !== undefined) wanted.push({ author: "owner", revision: owner });
    if (owner === undefined || latest > owner) wanted.push({ author: "agent", revision: latest });
    let missing = false, conflict = false;
    for (const { author, revision } of wanted) {
      const found = !validId(itemId) || !positive(revision) ? []
        : (byItem.get(itemId) ?? []).filter(row => row.author === author && row.revision === revision);
      const row = found[0];
      if (!row) { missing = true; continue; }
      if (new Set(found.map(fingerprint)).size > 1) { conflict = true; continue; }
      if (!readable(row)) { missing = true; continue; }
      if (row.state !== "current") continue;
      const entry = evidence(row);
      if (row.kind === "approval") approvals.push(entry);
      if (!needle || normalize(row.text).includes(needle) || normalize(row.itemId) === needle) items.push(entry);
    }
    if (conflict) conflicts.push(itemId);
    if (missing) unavailable++;
  }
  const newest = (a: Evidence, b: Evidence) => Date.parse(b.at) - Date.parse(a.at) || a.itemId.localeCompare(b.itemId);
  items.sort(newest);
  approvals.sort(newest);
  conflicts.sort();
  return { status: "ready", items, approvals, conflicts, unavailable };
}
