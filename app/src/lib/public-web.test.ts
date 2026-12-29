import { expect, it } from "vitest";
import { publicRequest, stripOpenAiTracking, supportedAnswer, unavailable, webConsentResponse, webTurn } from "./public-web";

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

it.each(["https://localhost", "http://example.org", "https://127.0.0.1/a", "https://user@example.com",
  "https://example.org/a?token=private", "https://example.org/#private", "пошукай user@example.com",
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

it("preserves catalog parameters, removes tracking and keeps user links strict", () => {
  const url = "https://kino.example.org/s?id=5";
  const answer = { text: "Афіша", urls: [url + "&utm_source=openai"] };
  expect(supportedAnswer({ query: "Кіно" }, answer, [{ url }], new Date()).sources).toEqual([url]);
  expect(supportedAnswer({ query: "Кіно" }, answer, [{ url: url + "1" }], new Date()).sources).toEqual([]);
  expect(publicRequest(url)).toBeUndefined();
  expect(publicRequest("Прочитай https://example.org/news.")?.page).toBe("https://example.org/news");
  expect(webTurn("Що йде в кіно?")?.clarify).toBeTruthy();
});

it("retains the query encoding consistently for a provider citation", () => {
  const url = "https://kino.example.org/s?q=a%20b&id=5";
  const tracked = "https://kino.example.org/s?q=a%20b&utm_source=openai&id=5";
  expect(stripOpenAiTracking(tracked)).toBe(url);
  expect(stripOpenAiTracking(url)).toBe(url);
  expect(supportedAnswer({ query: "Кіно" }, { text: "Афіша", urls: [tracked] }, [{ url }], new Date()).sources).toEqual([url]);
  expect(supportedAnswer({ query: "Кіно" }, { text: "Афіша", urls: [tracked] }, [{ url: url.replace("id=5","id=6") }], new Date()).sources).toEqual([]);
});

it("recognizes only an immediate, explicit spoken search consent or refusal", () => {
  const pending = { query: "Погода у Києві" };
  expect(webConsentResponse("Так!", pending)).toBe("yes");
  expect(webConsentResponse("Міа, так, шукай", pending, "Міа")).toBe("yes");
  expect(webConsentResponse("Ні, не шукай", pending)).toBe("no");
  expect(webConsentResponse("так, відкрий курс", pending)).toBeUndefined();
  expect(webConsentResponse("так", undefined)).toBeUndefined();
});
