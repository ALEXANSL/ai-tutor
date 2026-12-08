import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SubjectTopicFilter } from "./SubjectTopicFilter";

describe("SubjectTopicFilter", () => {
  it("shows only chips that have lessons, with counts", () => {
    const html = renderToStaticMarkup(<SubjectTopicFilter counts={{ deck: 2, video: 1, audio: 0 }} total={5}><div data-has="deck">A</div></SubjectTopicFilter>);
    expect(html).toContain("Усі уроки (5)");
    expect(html).toContain("Презентації з озвучкою (2)");
    expect(html).toContain("З відео (1)");
    expect(html).not.toContain("Аудіо");
    expect(html).toContain('data-topic-filter="all"');
  });
  it("starts from the filter in the link and shows no chips for text-only lessons", () => {
    expect(renderToStaticMarkup(<SubjectTopicFilter counts={{ video: 1 }} total={2} initial="video"><p /></SubjectTopicFilter>)).toContain('data-topic-filter="video"');
    expect(renderToStaticMarkup(<SubjectTopicFilter counts={{}} total={3}><p /></SubjectTopicFilter>)).not.toContain("role=\"group\"");
  });
});
