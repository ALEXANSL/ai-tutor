import { beforeEach, expect, it, vi } from "vitest";
import { homeworkFixture } from "@/server/homework/__fixtures__/work";
const f = vi.hoisted(() => ({ access: vi.fn(), actor: vi.fn(), origin: vi.fn(), source: vi.fn(), uploads: vi.fn(), begin: vi.fn(), run: vi.fn(), after: vi.fn(), read: vi.fn(), recover: vi.fn(), assignment: vi.fn(), gate: vi.fn(), help: { on: true } }));
vi.mock("next/server", async original => ({ ...await original<typeof import("next/server")>(), after: f.after }));
vi.mock("@/lib/homework", async original => { const real = await original<typeof import("@/lib/homework")>(); return Object.defineProperty({ ...real }, "HOMEWORK_HELP", { get: () => f.help.on, enumerable: true }); });
vi.mock("@/server/auth/guards", () => ({ requireLessonAccess: f.access }));
vi.mock("@/server/voice/service", () => ({ voiceActor: f.actor }));
vi.mock("@/server/lesson-hub/rules", () => ({ homeworkGate: f.gate }));
vi.mock("@/server/voice/http", () => ({ sameOrigin: f.origin }));
vi.mock("@/server/homework/source", () => ({ homeworkSource: f.source }));
vi.mock("@/server/homework/uploads", () => ({ homeworkUploads: f.uploads, MAX_HOMEWORK_UPLOAD: 3145728 }));
vi.mock("@/server/homework/service", () => ({ beginHomework: f.begin, runHomework: f.run, recoverHomework: f.recover }));
vi.mock("@/server/homework/store", () => ({ readHomework: f.read }));
vi.mock("@/server/eschool/homework", async original => ({ ...await original<typeof import("@/server/eschool/homework")>(), schoolAssignment: f.assignment, attachSchoolWork: vi.fn() }));
import { POST, GET } from "./route";
const id = "11111111-1111-4111-8111-111111111111";
function request(extra = {}) { const form = new FormData(); form.set("command", JSON.stringify({ id, requestId: id, revision: 0, question: "Підготуй реферат", format: "docx", pages: [], target: homeworkFixture().target, ...extra })); return new Request("https://example.test/api/homework", { method: "POST", body: form }); }
beforeEach(() => { vi.clearAllMocks(); f.origin.mockReturnValue(true); f.access.mockResolvedValue({ familyId: "family", ctx: { appUserId: "viewer" } }); f.gate.mockResolvedValue({}); f.actor.mockResolvedValue({ child: { id: "child" } }); f.source.mockImplementation(async () => ({ context: "", exercises: ["245"], pages: [75], resolved: { subjectId: "subject", topicId: "topic" } })); f.assignment.mockResolvedValue({ source: { text: "Нова умова" } }); f.uploads.mockResolvedValue({ names: [], text: "", documents: [] }); f.begin.mockResolvedValue({ work: homeworkFixture({ state: "running" }), started: true }); f.read.mockResolvedValue(null); });
it("checks origin and authentication before starting any child generation", async () => {
  f.origin.mockReturnValue(false); expect((await POST(request())).status).toBe(403); expect(f.access).not.toHaveBeenCalled();
  f.origin.mockReturnValue(true); f.access.mockRejectedValueOnce(new Error("denied")); await expect(POST(request())).rejects.toThrow("denied"); expect(f.begin).not.toHaveBeenCalled();
});
it("returns a persisted accepted request before background work, without exposing stored source context", async () => {
  const response = await POST(request()); expect(response.status).toBe(202); expect(f.after).toHaveBeenCalledOnce(); expect(f.run).not.toHaveBeenCalled();
  const value = await response.json(); expect(value.work.context).toBeUndefined(); expect(value.work.childId).toBeUndefined();
  expect(f.begin.mock.calls[0]!.slice(0, 3)).toEqual(["family", "child", id]);
});
it("does not schedule a duplicate accepted operation and rejects arbitrary textbook pages", async () => {
  f.begin.mockResolvedValue({ work: homeworkFixture(), started: false }); await POST(request()); expect(f.after).not.toHaveBeenCalled();
  expect((await POST(request({ pages: [999] }))).status).toBe(400); expect(f.begin).toHaveBeenCalledTimes(1);
});
it("does not return a work that the family/child scoped store cannot access", async () => {
  expect((await GET(new Request(`https://example.test/api/homework?id=${id}`))).status).toBe(404);
  expect(f.read).toHaveBeenCalledWith("family", "child", id);
});

it("asks for a photo, page or text instead of guessing a bare exercise number, before any generation (Q19)", async () => {
  const response = await POST(request({ question: "Вправа 300" }));
  expect(response.status).toBe(400); expect((await response.json()).message).toContain("Додай фото"); expect(f.begin).not.toHaveBeenCalled(); expect(f.after).not.toHaveBeenCalled();
  expect((await POST(request({ question: "Вправа 245" }))).status).toBe(202);
  expect((await POST(request({ question: "Вправа 300, с. 75" }))).status).toBe(202); expect(f.begin.mock.calls[1]![4].pages).toEqual([75]);
  expect((await POST(request({ question: "Вправа 300", pages: [75] }))).status).toBe(202);
});
it("remembers the teacher's text of a new work and keeps it for a started one after the school changes it (Q24)", async () => {
  await POST(request({ assignmentId: id })); expect(f.begin.mock.calls[0]![4].assignmentText).toBe("Нова умова");
  f.read.mockResolvedValue({ assignmentId: id, assignmentText: "Стара умова", turns: [] });
  await POST(request()); expect(f.begin.mock.calls[1]![4].assignmentText).toBe("Стара умова");
  expect(f.begin.mock.calls[1]![3].context).toContain("Стара умова"); expect(f.begin.mock.calls[1]![3].context).not.toContain("Нова умова");
});
it("starts an explanation, check or example, and none of them while the switch is off", async () => {
  const intents = ["explain", "check", "example"];
  f.help.on = false; for (const intent of intents) expect((await POST(request({ intent }))).status).toBe(400);
  expect(f.begin).not.toHaveBeenCalled(); expect(f.after).not.toHaveBeenCalled();
  f.help.on = true; for (const intent of intents) expect((await POST(request({ intent }))).status).toBe(202);
  expect(f.begin.mock.calls.map(call => call[4].intent)).toEqual(intents);
});

it("asks for the parent's steps before a finished work only, and never takes back a made one (T22)", async () => {
  f.gate.mockResolvedValue({ mission: { deckId: "deck", left: 2 }, attempt: true });
  const response = await POST(request()); expect(response.status).toBe(400);
  expect((await response.json()).message).toContain("залишилося питань — 2"); expect(f.begin).not.toHaveBeenCalled(); expect(f.after).not.toHaveBeenCalled();
  expect(f.gate).toHaveBeenCalledWith("family", "viewer", { subjectId: "subject", topicId: "topic" });
  expect((await POST(request({ intent: "explain" }))).status).toBe(202); expect((await POST(request({ intent: "check" }))).status).toBe(202);
  f.read.mockResolvedValue(homeworkFixture()); expect((await POST(request())).status).toBe(202);
  f.read.mockResolvedValue(homeworkFixture({ turns: [{ requestId: id, question: "Підготуй", format: "chat", pages: [], files: [], answer: null, at: "" }] }));
  expect((await POST(request())).status).toBe(202);
});
