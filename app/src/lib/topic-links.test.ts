import { describe, expect, it } from "vitest";
import { autoTopicIds, linkedTopicIds, needsAutoLink, TOPIC_LINKS_VERSION, withParentLink } from "./topic-links";
import { worksByTopic, type AheadBaseTopic, type PreparedWork } from "./subject-ahead";

const topic = (id: string, title: string): AheadBaseTopic => ({ id, title, pageFrom: null, pageTo: null, href: `/literature-v3/${id}` });
const lit = [
  topic("t-vertep-1", "«Вертеп Маленького Хлопчика»: різдвяне диво й реальність"),
  topic("t-eva", "Богдана Матіяш. «Єва і білосніжна квітка лілії»: мова турботи"),
  topic("t-vertep-2", "Ігор Калинець. «Вертеп Маленького Хлопчика»: родина на відстані"),
  topic("t-oslyk", "Олександр Гаврош. «Різдвяна історія ослика Хвостика»: пригода й співчуття"),
];

describe("D-211 autoTopicIds", () => {
  it("finds the work the slides keep naming when the title is a generic homework title", () => {
    const evidence = {
      titles: ["Добро, милосердя і головна думка твору: як самому виконати завдання про різдвяну казку"],
      headings: ["Різдвяна казка зі Львова", "Що таке вертеп?", "Вертеп Маленького Хлопчика", "Хто допоміг Маленькому Хлопчику?", "«Вертеп Маленького Хлопчика»: перші сторінки"],
    };
    expect(autoTopicIds(evidence, lit)).toEqual(["t-vertep-1", "t-vertep-2"]);
  });

  it("uses the title first", () => {
    expect(autoTopicIds({ titles: ["Богдана Матіяш. «Єва і білосніжна квітка лілії»: мова турботи"], headings: ["Вертеп Маленького Хлопчика", "Вертеп Маленького Хлопчика"] }, lit)).toEqual(["t-eva"]);
  });

  it("stays silent when two works are named about as often or one is named once", () => {
    expect(autoTopicIds({ titles: ["Різдво в літературі"], headings: ["Вертеп Маленького Хлопчика", "Різдвяна історія ослика Хвостика"] }, lit)).toEqual([]);
    expect(autoTopicIds({ titles: ["Різдво в літературі"], headings: ["Вертеп Маленького Хлопчика"] }, lit)).toEqual([]);
  });
});

describe("D-211 stored links", () => {
  const at = "2026-12-17T00:00:00.000Z";
  it("adds automatic links to the lesson's own, while audit and parent links replace them", () => {
    expect(linkedTopicIds(["a"], { ids: ["b"], by: "auto", v: TOPIC_LINKS_VERSION, at })).toEqual({ ids: ["a", "b"], pinned: false });
    expect(linkedTopicIds(["wrong"], { ids: ["right"], by: "audit", v: TOPIC_LINKS_VERSION, at })).toEqual({ ids: ["right"], pinned: true });
    expect(linkedTopicIds(["a"], { ids: [], by: "parent", v: TOPIC_LINKS_VERSION, at })).toEqual({ ids: [], pinned: true });
  });

  it("re-checks only missing or outdated automatic links", () => {
    expect(needsAutoLink(undefined)).toBe(true);
    expect(needsAutoLink({ ids: [], by: "auto", v: TOPIC_LINKS_VERSION - 1, at })).toBe(true);
    expect(needsAutoLink({ ids: [], by: "auto", v: TOPIC_LINKS_VERSION, at })).toBe(false);
    expect(needsAutoLink({ ids: [], by: "parent", v: 0, at })).toBe(false);
  });

  it("a parent's link adds or removes one topic", () => {
    expect(withParentLink(["a"], "b", true, at)).toMatchObject({ ids: ["a", "b"], by: "parent" });
    expect(withParentLink(["a", "b"], "a", false, at)).toMatchObject({ ids: ["b"], by: "parent" });
  });

  it("a pinned work with no topics is not matched by its title again", () => {
    const work: PreparedWork = { kind: "deck", id: "w", title: "Богдана Матіяш. «Єва і білосніжна квітка лілії»: мова турботи", state: "done", href: "/x", topicIds: [] };
    expect([...worksByTopic([work], lit).keys()]).toEqual(["t-eva"]);
    expect([...worksByTopic([{ ...work, pinned: true }], lit).keys()]).toEqual([]);
  });
});
