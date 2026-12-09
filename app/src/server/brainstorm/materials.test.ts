import { describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";

vi.mock("@/server/ai/router", () => ({ callVisionStructured: vi.fn(async () => ({ result: { text: "Текст із фото" }, costUsd: 0.01 })) }));
vi.mock("@/server/catalog/catalog", () => ({ loadCatalog: vi.fn() }));
vi.mock("@/server/decks/store", () => ({ getDeck: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: vi.fn() }));
vi.mock("@/server/search/search", () => ({ searchMaterials: vi.fn() }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: vi.fn() }));

const { readOne, isStagingPath, stagingPath } = await import("./materials");
const FAMILY = "11111111-1111-4111-8111-111111111111";

const docx = (text: string) => zipSync({ "word/document.xml": strToU8(`<w:document><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`) });
const xlsx = () => zipSync({
  "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="Бюджет" sheetId="1"/></sheets></workbook>'),
  "xl/sharedStrings.xml": strToU8("<sst><si><t>Стаття</t></si><si><t>Сума</t></si></sst>"),
  "xl/worksheets/sheet1.xml": strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>ElevenLabs</t></is></c><c r="B2"><v>22</v></c></row></sheetData></worksheet>'),
});

describe("brainstorm materials: reading files", () => {
  it("reads text, JSON, Word and Excel", async () => {
    expect((await readOne(FAMILY, strToU8("# План\nкрок"), "md", "a.md")).text).toBe("# План\nкрок");
    expect((await readOne(FAMILY, strToU8('{"a":1}'), "json", "a.json")).text).toContain('"a": 1');
    expect((await readOne(FAMILY, docx("Ідея уроку"), "docx", "a.docx")).text).toContain("Ідея уроку");
    const sheet = await readOne(FAMILY, xlsx(), "xlsx", "b.xlsx");
    expect(sheet.text).toContain("Аркуш «Бюджет»");
    expect(sheet.text).toContain("ElevenLabs\t22");
  });

  it("reads a ZIP of documents and skips pictures and nested archives", async () => {
    const zip = zipSync({ "docs/a.md": strToU8("перший"), "docs/b.docx": docx("другий"), "pic.png": new Uint8Array([1, 2]), "inner.zip": new Uint8Array([1]), "__MACOSX/x.md": strToU8("сміття") });
    const r = await readOne(FAMILY, zip, "zip", "pack.zip");
    expect(r.text).toContain("## docs/a.md\nперший");
    expect(r.text).toContain("другий");
    expect(r.text).not.toContain("сміття");
    expect(r.note).toContain("пропущено 2");
  });

  it("describes a picture with the vision model and counts its cost", async () => {
    const r = await readOne(FAMILY, new Uint8Array([0xff, 0xd8, 0xff]), "jpeg", "photo.jpg");
    expect(r.text).toBe("Текст із фото");
    expect(r.costUsd).toBe(0.01);
  });

  it("rejects binary text and unknown archives", async () => {
    await expect(readOne(FAMILY, new Uint8Array([0x61, 0, 0x62]), "txt", "x.txt")).rejects.toThrow("двійковий");
    await expect(readOne(FAMILY, strToU8("not a zip"), "zip", "x.zip")).rejects.toThrow("ZIP");
  });

  it("accepts only this family's staging paths", () => {
    const p = stagingPath(FAMILY, "План.docx");
    expect(isStagingPath(FAMILY, p)).toBe(true);
    expect(isStagingPath("22222222-2222-4222-8222-222222222222", p)).toBe(false);
    expect(isStagingPath(FAMILY, `${FAMILY}/brainstorm/../x.docx`)).toBe(false);
  });
});
