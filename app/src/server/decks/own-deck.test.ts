import { beforeEach, describe, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ material: vi.fn(), subject: vi.fn(), insert: vi.fn(), confirm: vi.fn(), schedule: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({
  select: (table: string) => { const chain = { eq: () => chain, neq: () => chain, maybeSingle: table === "materials" ? f.material : f.subject }; return chain; },
  insert: f.insert,
}) }));
vi.mock("@/server/drive/upload", () => ({ confirmUpload: f.confirm }));
vi.mock("./lesson-deck", () => ({ scheduleDeck: f.schedule }));
vi.mock("./placement", () => ({ deckLessonOptions: vi.fn(async () => []) }));
vi.mock("./store", () => ({ DECK_TYPE: "presentation.deck", getDeck: vi.fn(), updateDeck: vi.fn() }));
vi.mock("@/server/audiobooks/store", () => ({ documentId: () => "deck-id" }));
import { ownDeckFromMaterial } from "./own-deck";

const subject = "a68ced39-b8d2-426b-89f2-f1ae295a0142";
const pptx = { drive_file_id: "drive1", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", name: "Моя перша вебсторінка HTML.pptx", subject_id: null };
const base = { materialId: "b811ad3d-d561-4582-b10c-ed981bbf1ddc", subjectId: subject, topicId: null, idea: "не змінювати контент презентації, підготувати якісну озвучку", sourceText: "", output: "presentation" };
beforeEach(() => {
  vi.resetAllMocks();
  f.material.mockResolvedValue({ data: pptx });
  f.subject.mockResolvedValue({ data: { id: subject } });
  f.insert.mockResolvedValue({ error: null });
  f.confirm.mockResolvedValue({ id: "drive1", name: "Моя перша вебсторінка HTML.pptx", format: "pptx", md5Checksum: "md5" });
});

describe("Майстерня keeps the parent's own PPTX (D-197)", () => {
  it("voices the uploaded deck as it is when the wish says not to change it", async () => {
    expect(await ownDeckFromMaterial("family", base)).toBe("deck-id");
    const saved = f.insert.mock.calls[0]![1].payload;
    expect(saved).toMatchObject({ driveId: "drive1", subjectId: subject, title: "Моя перша вебсторінка HTML", state: "processing", wishes: base.idea });
    expect(saved.generated).toBeUndefined();
    expect(f.schedule).toHaveBeenCalledWith("family", "deck-id");
  });
  it("follows the tick over the wording", async () => {
    expect(await ownDeckFromMaterial("family", { ...base, voiceAsIs: false })).toBeNull();
    expect(await ownDeckFromMaterial("family", { ...base, idea: "Зроби урок з цієї презентації", voiceAsIs: true })).toBe("deck-id");
  });
  it("leaves new lessons, other files and practice to the AI team", async () => {
    expect(await ownDeckFromMaterial("family", { ...base, idea: "Зроби урок з прикладами" })).toBeNull();
    expect(await ownDeckFromMaterial("family", { ...base, output: "practice" })).toBeNull();
    f.material.mockResolvedValue({ data: { ...pptx, mime: "application/pdf", name: "book.pdf" } });
    expect(await ownDeckFromMaterial("family", base)).toBeNull();
    expect(f.insert).not.toHaveBeenCalled();
  });
  it("asks for a subject when neither the form nor the file has one", async () => {
    await expect(ownDeckFromMaterial("family", { ...base, subjectId: null })).rejects.toThrow("Обери предмет");
  });
});
