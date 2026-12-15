import { describe, expect, it } from "vitest";
import { codeRuns, highlightParts, htmlPreview, looksLikeHtml } from "./code-example";

describe("D-195 code examples", () => {
  it("colours a code line without changing its text", () => {
    for (const [lang, line] of [["html", '  <a href="https://uk.wikipedia.org">Вікіпедія</a>'], ["python", 'for i in range(1, 4):  # три рази'], ["javascript", 'const name = "Оля"; // ім’я'], ["css", "h1 { color: #ff7a50; font-size: 32px; }"]] as const) {
      const runs = codeRuns(lang, line);
      expect(runs.map(r => r.text).join("")).toBe(line);
    }
    expect(codeRuns("html", "<p>Привіт</p>")).toEqual([{ text: "<p>", tone: "tag" }, { text: "Привіт", tone: "plain" }, { text: "</p>", tone: "tag" }]);
    expect(codeRuns("python", "print(1)").find(r => r.text === "print")?.tone).toBe("keyword");
  });

  it("reads a page the way a browser shows it: tab title, headings, lists, links and pictures", () => {
    const page = htmlPreview(`<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Мої захоплення</title></head>
<body><h1>Привіт!</h1><p>Я люблю <strong>малювати</strong> &amp; грати.</p>
<ul><li>Малювання</li><li>Волейбол</li></ul><ol><li>Перше</li></ol>
<a href="https://uk.wikipedia.org">Вікіпедія</a><img src="cat.jpg" alt="Мій кіт"></body></html>`);
    expect(page.title).toBe("Мої захоплення");
    expect(page.blocks.map(b => b.kind)).toEqual(["h1", "p", "li", "li", "li", "p", "img"]);
    expect(page.blocks[1]!.runs).toEqual([{ text: "Я люблю " }, { text: "малювати", bold: true }, { text: " & грати." }]);
    expect(page.blocks[2]!.marker).toBe("•"); expect(page.blocks[4]!.marker).toBe("1.");
    expect(page.blocks[5]!.runs[0]).toEqual({ text: "Вікіпедія", link: true });
    expect(page.blocks[6]!.runs[0]!.text).toBe("Мій кіт");
    // Nothing from head, and no doctype, is shown on the page.
    expect(JSON.stringify(page.blocks)).not.toMatch(/DOCTYPE|utf-8|захоплення/u);
    expect(looksLikeHtml("<p>Так</p>")).toBe(true); expect(looksLikeHtml("print(1)")).toBe(false);
  });

  it("marks the highlighted fragments of a sentence", () => {
    expect(highlightParts("Навесні прилетіли шпаки.", ["шпаки", "прилетіли"])).toEqual([
      { text: "Навесні ", marked: false }, { text: "прилетіли", marked: true }, { text: " ", marked: false }, { text: "шпаки", marked: true }, { text: ".", marked: false }]);
  });
});
