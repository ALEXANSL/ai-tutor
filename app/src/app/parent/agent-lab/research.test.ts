import { coursePlan } from "./plans";
import { readRevision } from "./official";
import { expect, it, vi } from "vitest";
import { agents, skills, threshold, shortlist, status } from "./research";
import { sources, topics } from "./fixtures";
import { monitor } from "./monitor";

it("fits only consistent examples and preserves bounds", () => {
  expect(threshold(15, [{ value: 20, pass: false }])).toBe(21);
  expect(threshold(15, [{ value: 10, pass: true }])).toBe(10);
  expect(
    threshold(15, [
      { value: 10, pass: true },
      { value: 11, pass: false },
    ]),
  ).toBeNull();
  expect(threshold(15, [{ value: NaN, pass: true }])).toBeNull();
});

it("pins versions until the agent switches", () => {
  const updated = skills.map((s, i) => (i ? s : { ...s, versions: [15, 50] }));
  const run = (version: number) =>
    shortlist(
      topics,
      sources,
      0,
      agents.map((a, i) =>
        i
          ? a
          : {
              ...a,
              version,
              examples: [{ version: 1, value: 10, pass: true }],
            },
      ),
      updated,
    )
      .filter((t) => t.ready)
      .map((t) => t.title);
  expect(run(1)).toEqual(topics.slice(0, 2).map((t) => t.title));
  expect(run(2)).toEqual([]);
  expect(run(1)).toHaveLength(2);
});

it("does not let training bypass evidence checks, even for the fastest growing topic", () => {
  const team = agents.map((a) => ({
    ...a,
    examples: [{ version: 1, value: 0, pass: true }],
  }));
  const ready = (rows: typeof sources) =>
    shortlist(topics, rows, 0, team, skills).filter((t) => t.ready);
  expect(ready(sources)).toHaveLength(2);
  expect(ready(sources.map((s) => ({ ...s, publisher: "same" })))).toHaveLength(
    0,
  );
  expect(ready([])).toHaveLength(0);
  expect(shortlist(topics, sources, 1, team, skills).some((t) => t.ready)).toBe(
    false,
  );
});

it("checks on schedule, retains unapproved changes and retries failures", async () => {
  const read = vi.fn(async () => "v2");
  const changed = await monitor(sources, 1, read);
  expect(read).toHaveBeenCalledTimes(3);
  expect(status(changed[0]!, 1)).toMatch(/Зміна/);
  await monitor(changed, 1, read);
  expect(read).toHaveBeenCalledTimes(3);
  const failed = await monitor(changed, 2, async () => {
    throw Error();
  });
  expect(failed[0]!.observed).toBeNull();
  const retry = await monitor(failed, 2, read);
  expect(retry[0]!.approved).toBe("v1");
  expect(retry[0]!.observed).toBe("v2");
  await monitor(retry, 7, read);
  expect(read).toHaveBeenCalledTimes(12);
});

it("uses a fixed URL without credentials or redirects, rejecting arbitrary URLs and invalid feeds", async () => {
  const request = vi.fn(
    async () =>
      new Response("<rss><channel><item>Demo</item></channel></rss>", {
        headers: { "content-type": "application/rss+xml" },
      }),
  );
  await expect(readRevision("https://example.org", request)).rejects.toThrow();
  await expect(readRevision("constructor", request)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  expect(await readRevision("openai", request)).toMatch(/^[a-f0-9]{64}$/);
  expect(request).toHaveBeenCalledWith(
    "https://openai.com/news/rss.xml",
    expect.objectContaining({
      redirect: "error",
      credentials: "omit",
    }),
  );
  await expect(
    readRevision("google", async () => new Response("login")),
  ).rejects.toThrow();
  await expect(
    readRevision(
      "google",
      async () =>
        new Response("<rss><item>", {
          headers: { "content-type": "text/xml" },
        }),
    ),
  ).rejects.toThrow();
});

it("quotes focused series only with explicit rates", () => {
  for (const t of topics) {
    expect(coursePlan(t.title, 4, "10", "0.12")).toMatchObject({
      minutes: 80,
      budgetUSD: 19.6,
    });
    expect(coursePlan(t.title, 5, "0", "1")?.modules).toHaveLength(5);
    expect(coursePlan(t.title, 5, "", "1")?.budgetUSD).toBeNull();
    expect(coursePlan(t.title, 16, "1", "1")).toBeNull();
  }
});
