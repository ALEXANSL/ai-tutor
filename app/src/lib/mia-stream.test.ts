import { it, expect } from "vitest";
import { openingPhrase, receiveVoice, responsesBody } from "./mia-stream";

const encode = (s: string) => new TextEncoder().encode(s);
function packets(text: string) {
  return new ReadableStream<Uint8Array>({
    start(c) { for (const byte of encode(text)) c.enqueue(Uint8Array.of(byte)); c.close(); },
  });
}
it("waits for a complete first field and decodes escapes exactly once", () => {
  const played: string[] = [];
  const delta = openingPhrase(s => played.push(s));
  delta('{"answerUk":"Місто \\"Ки');
  expect(played).toEqual([]);
  delta('їв\\".",');
  expect(played).toEqual(['Місто "Київ".']);
  delta('"moreUk":"Ще."}');
  expect(played.length).toBe(1);
});
it("preserves provider usage across arbitrary UTF-8 and event boundaries", async () => {
  const frames = [
    { type: "response.output_text.delta", delta: "Привіт" },
    { type: "response.completed", response: { status: "completed", usage: { output_tokens: 7 } } },
  ];
  let out = "";
  const result = await responsesBody(packets(frames.map(f => "data: " + JSON.stringify(f) + "\r\n\r\n").join("")), s => { out += s; });
  expect(out).toBe("Привіт");
  expect(result).toEqual(frames[1]!.response);
});
it("starts before the server finishes, then reads only the suffix", async () => {
  let finish!: () => void;
  const body = new ReadableStream<Uint8Array>({ start(c) {
    c.enqueue(encode('{"first":"Вітаю!"}\n'));
    finish = () => { c.enqueue(encode('{"reply":"Вітаю! Як день?"}\n')); c.close(); };
  } });
  let said = "";
  const result = await receiveVoice(new Response(body, { headers: { "content-type": "application/x-ndjson" } }),
    first => { said = first; finish(); });
  expect(said).toBe("Вітаю!");
  expect(result).toEqual({ reply: "Вітаю! Як день?", rest: "Як день?" });
});
it("does not replay a single sentence and still accepts older servers", async () => {
  const msg = '{"first":"Так."}\n{"reply":"Так."}\n';
  const response = new Response(packets(msg), { headers: { "content-type": "application/x-ndjson" } });
  expect((await receiveVoice(response, () => {})).rest).toBe("");
  expect((await receiveVoice(Response.json({ reply: "Так." }), () => {})).rest).toBe("Так.");
});
it("rejects partial, conflicting or failed replies", async () => {
  for (const suffix of ["", '{"error":true}', '{"reply":"Інше."}']) {
    let failed = false;
    try {
      await receiveVoice(new Response(packets('{"first":"Так."}\n' + suffix),
        { headers: { "content-type": "application/x-ndjson" } }), () => {});
    } catch { failed = true; }
    expect(failed).toBe(true);
  }
  let interrupted = false;
  try { await responsesBody(packets('data: {"type":"response.incomplete"}\n'), () => {}); }
  catch { interrupted = true; }
  expect(interrupted).toBe(true);
});
