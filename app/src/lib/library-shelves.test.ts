import { expect, it } from "vitest";
import { cleanLabel, libraryLabel, searchLabel } from "./library-shelves";
import { matchLibraryCommand } from "./library-command";
import { bookFixture } from "@/server/audiobooks/__fixtures__/part";

const source = { title: null, name: "6-klas-matematyka-ister-2023(2).pdf", format: "pdf" };
it("explains a school filename without indexing the original filename", () => {
  const label = libraryLabel(source, {});
  expect(label).toMatchObject({ title: "Математика · 6 клас · 2023", shelf: "textbook", grade: 6 });
  const book = { ...bookFixture, ...label };
  expect(searchLabel(book)).not.toContain("ister");
  expect(matchLibraryCommand("математика 6 клас", [book], []).books).toHaveLength(1);
  expect(matchLibraryCommand("математика 7 клас", [book], []).books).toHaveLength(0);
});
it("prefers metadata, preserves a real title and lets a parent correct classification", () => {
  const novel = { ...source, kind: "literary_work", title: "Острів скарбів" };
  expect(libraryLabel(novel, {})).toMatchObject({ shelf: "book", title: "Острів скарбів" });
  expect(libraryLabel(source, { displayTitle: "Наші вправи", shelf: "file" })).toMatchObject({ shelf: "file", title: "Наші вправи" });
  expect(libraryLabel({ ...source, kind: "textbook", subject: { name_uk: "Алгебра" }, grade: 7 }, {}).title).toContain("Алгебра · 7 клас");
});
it("separates EPUBs, files and presentations and avoids scan ids", () => {
  expect(libraryLabel({ ...source, name: "робінзон_крузо.epub", format: "epub" }, {})).toMatchObject({ shelf: "book", title: "Робінзон крузо" });
  expect(libraryLabel({ ...source, name: "Презентація_Київ.pdf" }, {}).shelf).toBe("presentation");
  expect(libraryLabel({ ...source, name: "scan_20260101.pdf" }, {})).toMatchObject({ title: "Навчальний матеріал", shelf: "file" });
  expect(libraryLabel({ ...source, name: "Океани.pptx", format: "manual" }, {}).shelf).toBe("presentation");
  expect(cleanLabel("Аліса у Дивокраї (2).epub")).toBe("Аліса у Дивокраї");
});

it("removes technical labels without classifying every school PDF as a textbook", () => {
  expect(cleanLabel("README.md")).toBe("");
  expect(cleanLabel("Назва.indd")).toBe("Назва");
  expect(cleanLabel("upload-123456-123.pptx")).toBe("");
  const school = { format: "pdf", subject: { name_uk: "Географія" }, grade: 6, name: "копія.pdf", title: "Урок 1" };
  expect(libraryLabel({ ...school, kind: "textbook" }, {}).title).toBe("Географія · 6 клас");
  expect(libraryLabel({ ...school, kind: "other" }, {}).shelf).toBe("file");
  expect(libraryLabel({ ...school, kind: "other", name: "Підручник.pdf" }, {}).shelf).toBe("textbook");
});
