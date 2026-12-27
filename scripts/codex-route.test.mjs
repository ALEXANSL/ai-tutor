import assert from "node:assert/strict";
import test from "node:test";
import { choose, run } from "./codex-route.mjs";

test("routine vs code and mixed work", () => {
  assert.equal(choose("Переклади опис уроку").model, "gpt-6.1-terra");
  assert.equal(choose("Підсумуй зміни та виправ помилку").model, "gpt-6.2-sol");
  assert.equal(choose("Format " + "x".repeat(4001)).model, "gpt-6.2-sol");
});
test("Astra needs both a complex request and an explicit flag", () => {
  assert.equal(choose("Міграція бази --allow-astra").model, "gpt-6.2-sol");
  assert.equal(choose("Міграція бази", true).model, "gpt-6.3-astra");
  assert.equal(choose("Переклади текст", true).model, "gpt-6.1-terra");
});
test("dry runs and invalid options never start Codex", () => {
  assert.equal(run([], "hello", assert.fail), 0);
  assert.throws(() => run(["--run"], " ", assert.fail));
  assert.throws(() => run(["--run", "--other"], "text", assert.fail));
});
test("exactly one invocation, input only on stdin and no shell", () => {
  let calls = 0;
  const prompt = "Fix bug; $(echo unsafe)";
  assert.equal(run(["--run"], prompt, (_, args, opts) => {
    calls++;
    assert.deepEqual(args, ["exec", "--model", "gpt-6.2-sol", "-"]);
    assert.equal(opts.input, prompt);
    assert.equal(opts.shell, false);
    return { status: 7 };
  }), 7);
  assert.equal(calls, 1);
});
