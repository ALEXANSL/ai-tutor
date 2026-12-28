import { expect, it } from "vitest";
import { publicRequest, supportedAnswer, unavailable, webTurn } from "./public-web";

it("keeps the place across a short follow-up without attaching chat history", () => {
  const forecast = webTurn("Яка погода у Києві?");
  expect(webTurn("А завтра?", forecast)?.query).toMatch(/Києві.*завтра/u);
  expect(webTurn("А завтра?")).toBeUndefined();
  expect(webTurn("Які зараз акції в магазині Аврора?")).toBeDefined();
  expect(webTurn("Знайди в інтернеті розклад виставки")).toBeDefined();
  expect(webTurn("Статистика наших каналів")).toBeUndefined();
  expect(webTurn("Створи урок про погоду")).toBeUndefined();
  const cinema = webTurn("Що йде в найближчому кінотеатрі?");
  expect(cinema?.clarify).toBeTruthy();
  expect(webTurn("Київ, Поділ", cinema)?.query).toContain("Поділ");
});

it.each(["https://localhost", "http://example.org", "https://127.0.0.1/a", "https://user@site.org",
  "https://example.org/a?token=private", "https://example.org/#private", "пошукай user@example.org",
  "пошукай +380 50 123 45 67"])("blocks unsafe input: %s", words => {
  expect(publicRequest(words)).toBeUndefined();
});

it("requires the requested page itself and refuses fabricated sources", () => {
  const url = "https://example.org/news";
  const request = publicRequest("Прочитай " + url)!;
  expect(request.page).toBe(url);
  const answer = { text: "Демо", urls: [url] };
  const now = new Date(0);
  expect(supportedAnswer(request, answer, [{ url }], now)).toEqual({ reply: "Демо", sources: [url], checkedAt: now.toISOString() });
  expect(supportedAnswer(request, answer, [], now).reply).toBe(unavailable);
  const other = "https://example.org/other";
  expect(supportedAnswer(request, { ...answer, urls: [other] }, [{ url: other }], now).reply).toBe(unavailable);
});
