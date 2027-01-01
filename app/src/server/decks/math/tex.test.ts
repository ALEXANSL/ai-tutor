import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { renderTex } from "./tex";

describe("renderTex", () => {
  it("draws what the maths rules tell the author to write: a boxed common divisor and a crossed-out equality", async () => {
    const plain = await renderTex("1,\\ 2,\\ 4"), boxed = await renderTex("1,\\ 2,\\ \\boxed{4}"), wrong = await renderTex("\\xcancel{2+2=5}");
    expect(boxed.w).toBeGreaterThan(plain.w);
    expect(wrong.w).toBeGreaterThan(0);
  });
});
