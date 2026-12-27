import { beforeEach, describe, expect, it, vi } from "vitest";
import { TUTOR_VOICE } from "@/lib/tutor-voice";
import type { ChildProfileRow } from "@/server/db/types";
import { URGENT_REPLY_UK } from "@/server/safety/urgentReplyUk";
const m = vi.hoisted(() => ({ budget: vi.fn(), access: vi.fn(), context: vi.fn(), gender: vi.fn(), seed: vi.fn(), create: vi.fn(), read: vi.fn(), renew: vi.fn(), stop: vi.fn(), claim: vi.fn(), release: vi.fn(), stt: vi.fn(), tts: vi.fn(), chat: vi.fn(), topicChat: vi.fn(), deckChat: vi.fn(), friendChat: vi.fn() }));
vi.mock("@/server/voice/lessonContext", async importOriginal => ({ ...await importOriginal<typeof import("./lessonContext")>(), resolveLessonVoiceTarget: m.context }));
vi.mock("@/server/voice/lessonAccess", () => ({ assertLessonVoiceAccess: m.access }));
vi.mock("@/server/voice/leases", () => ({ createLease: m.create, readLease: m.read, renewLease: m.renew, stopLease: m.stop, claimLease: m.claim, releaseLease: m.release }));
vi.mock("@/server/voice/config", () => ({ ensureLessonVoiceConfig: m.seed }));
vi.mock("@/server/ai/router", () => ({ transcribeAudio: m.stt, callAudio: m.tts }));
vi.mock("@/server/lessons/narration", () => ({ narrationDeps: () => "elevenlabs-first" }));
vi.mock("@/server/ai/store", () => ({ getBudgetState: m.budget }));
vi.mock("@/server/env", () => ({ getServerSecret: () => "test-key" }));
vi.mock("@/server/persona/queries", () => ({ getTutorGender: m.gender }));
vi.mock("@/server/lessons/chat", () => ({ askTopicChat: m.chat, getOrCreateTopicChat: m.topicChat }));
vi.mock("@/server/lessons/deckChat", () => ({ getOrCreateDeckChat: m.deckChat }));
vi.mock("@/server/lessons/friendChat", () => ({ askFriendChat: m.friendChat }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: (familyId: string) => ({ familyId, select: (table: string) => {
  const self = { eq: () => self, maybeSingle: async () => ({ data: table === "subjects" ? { name_uk: "Географія" } : table === "topics" ? { title: "Форма Землі" } : null }) }; return self;
} }) }));
const { manageVoice, voiceTurn } = await import("./service");
const id = "10000000-0000-4000-8000-000000000001";
const actor = { familyId: "family", child: { id: "child", nickname: "Зірочка", tutor_name: "Ліра", tutor_name_gender: "f" } as ChildProfileRow };
const target = { kind: "chapter" as const, lessonId: id, stepId: "screen" };
const lease = { id, target: { ...target, voiceId: TUTOR_VOICE.f }, expires_at: "2030-01-01T00:00:00.000Z", claim: "claim" };
const context = { subjectId: "geography", topicId: "earth", context: "Полярний радіус менший за екваторіальний" };
const audio = new File(["audio"], "voice.webm", { type: "audio/webm" });
const answer = { id: "message", author: "ai", content: "Земля сплюснута біля полюсів.", createdAt: "2026-10-21T00:00:00Z" };
beforeEach(() => {
  vi.resetAllMocks(); m.budget.mockResolvedValue("normal"); m.context.mockResolvedValue(context); m.access.mockResolvedValue({ subjectId: context.subjectId, topicId: context.topicId }); m.gender.mockResolvedValue("f"); m.seed.mockResolvedValue(undefined);
  for (const f of [m.create, m.read, m.renew, m.stop, m.claim]) f.mockResolvedValue(lease);
  m.release.mockResolvedValue(undefined); m.topicChat.mockResolvedValue("chat"); m.stt.mockResolvedValue({ result: "Чому до полюса ближче?", audioSeconds: 4 });
  m.chat.mockResolvedValue(answer); m.tts.mockResolvedValue({ result: { audioBase64: "AAAA", mimeType: "audio/mpeg" } });
  m.friendChat.mockResolvedValue(answer);
});
describe("lesson voice orchestration", () => {
  it("starts only with trusted context, allowed budget and configured routes", async () => {
    expect(await manageVoice(actor, { target })).toEqual({ id, expiresAt: lease.expires_at });
    expect(m.context).toHaveBeenCalledWith("family", "child", target); expect(m.seed).toHaveBeenCalledWith("family");
    expect(m.create.mock.calls[0]!.slice(1)).toEqual(["child", "chat", { ...target, voiceId: TUTOR_VOICE.f }]);
  });
  it("rejects forged context and new starts after budget exhaustion", async () => {
    await expect(manageVoice(actor, { target: { ...target, context: "forged" } })).rejects.toThrow();
    m.budget.mockResolvedValue("budget"); await expect(manageVoice(actor, { target })).rejects.toThrow("voice_budget"); expect(m.create).not.toHaveBeenCalled();
  });
  it("allows stopping after budget exhaustion without resolving content", async () => {
    m.budget.mockResolvedValue("hard_stop"); await expect(manageVoice(actor, { id, action: "stop" })).resolves.toMatchObject({ id }); expect(m.context).not.toHaveBeenCalled();
  });
  it("lets an ongoing lesson continue in budget mode without daily duration limits", async () => {
    m.budget.mockResolvedValue("budget"); await expect(manageVoice(actor, { id, action: "renew" })).resolves.toMatchObject({ id }); expect(m.renew).toHaveBeenCalled(); expect(m.context).not.toHaveBeenCalled(); expect(m.access).toHaveBeenCalled();
  });
  it("transcribes then speaks the moderated answer using server lesson context", async () => {
    expect(await voiceTurn(actor, id, audio)).toMatchObject({ text: "Чому до полюса ближче?", message: answer, audio: { audioBase64: "AAAA" }, endConversation: false });
    expect(m.chat.mock.calls[0]!.slice(-2)).toEqual([undefined, { voice: true, stepContext: context.context }]);
    expect(m.tts).toHaveBeenCalledWith("voice_reply", expect.objectContaining({ text: answer.content, voiceId: TUTOR_VOICE.f }), expect.objectContaining({ familyId: "family", ref: { table: "messages", id } }), "elevenlabs-first");
    expect(m.release.mock.calls[0]!.slice(1)).toEqual(["child", id, "claim"]);
    expect(m.context).toHaveBeenCalledTimes(1);
    expect(m.access).toHaveBeenCalledTimes(5);
  });
  it.each([new File([], "empty.webm", { type: "audio/webm" }), new File([new Uint8Array(1_000_001)], "big.webm", { type: "audio/webm" }), new File(["text"], "text.txt", { type: "text/plain" })])("rejects invalid audio before claiming or paid calls", async file => {
    await expect(voiceTurn(actor, id, file)).rejects.toThrow("voice_audio"); expect(m.claim).not.toHaveBeenCalled(); expect(m.stt).not.toHaveBeenCalled();
  });
  it("rejects confirmed long audio after accounting for transcription", async () => {
    m.stt.mockResolvedValue({ result: "Long", audioSeconds: 31 }); await expect(voiceTurn(actor, id, audio)).rejects.toThrow("voice_audio"); expect(m.stop).toHaveBeenCalled(); expect(m.chat).not.toHaveBeenCalled(); expect(m.release).toHaveBeenCalled();
  });
  it("does not generate a reply after stop during transcription", async () => {
    m.read.mockResolvedValueOnce(lease).mockRejectedValue(new Error("voice_expired")); await expect(voiceTurn(actor, id, audio)).rejects.toThrow("voice_expired"); expect(m.chat).not.toHaveBeenCalled(); expect(m.tts).not.toHaveBeenCalled();
  });
  it("does not start speech after stop during reply generation", async () => {
    m.read.mockResolvedValueOnce(lease).mockResolvedValueOnce(lease).mockResolvedValueOnce(lease).mockRejectedValue(new Error("voice_expired"));
    expect(await voiceTurn(actor, id, audio)).toMatchObject({ message: answer, audio: null, endConversation: true, endReason: "inactive" }); expect(m.tts).not.toHaveBeenCalled();
  });
  it("preserves the text when speech generation fails", async () => {
    m.tts.mockRejectedValue(new Error("provider down")); expect(await voiceTurn(actor, id, audio)).toMatchObject({ message: answer, audio: null });
  });
  it("ends on the deterministic urgent safety reply", async () => {
    m.chat.mockResolvedValue({ ...answer, content: URGENT_REPLY_UK }); expect(await voiceTurn(actor, id, audio)).toMatchObject({ endConversation: true, endReason: "safety" }); expect(m.tts.mock.calls[0]![1].text).toBe(URGENT_REPLY_UK);
  });
  it("does not fabricate a reply for empty recognized speech", async () => {
    m.stt.mockResolvedValue({ result: "  ", audioSeconds: 1 }); expect(await voiceTurn(actor, id, audio)).toEqual({ text: "" }); expect(m.chat).not.toHaveBeenCalled(); expect(m.release).toHaveBeenCalled();
  });
});

describe("friend-chat voice (US-8.5/S46)", () => {
  const friendChatId = "20000000-0000-4000-8000-000000000001";
  const friendTarget = { kind: "friend" as const, chatId: friendChatId };
  const friendContext = { context: "Вільна розмова з дитиною поза уроком (ШІ-друг)." };
  const friendLease = { id, target: { ...friendTarget, voiceId: TUTOR_VOICE.f }, expires_at: lease.expires_at, claim: "claim" };
  beforeEach(() => {
    m.context.mockResolvedValue(friendContext);
    m.access.mockResolvedValue({});
    for (const f of [m.create, m.read, m.renew, m.stop, m.claim]) f.mockResolvedValue(friendLease);
  });
  it("starts a session directly in the target's own named friend chat, never a topic chat", async () => {
    expect(await manageVoice(actor, { target: friendTarget })).toEqual({ id, expiresAt: lease.expires_at });
    expect(m.topicChat).not.toHaveBeenCalled();
    expect(m.create.mock.calls[0]!.slice(1)).toEqual(["child", friendChatId, { ...friendTarget, voiceId: TUTOR_VOICE.f }]);
  });
  it("answers via the free-topic friend chat, not the subject/topic-bound one", async () => {
    expect(await voiceTurn(actor, id, audio)).toMatchObject({ message: answer, audio: { audioBase64: "AAAA" } });
    expect(m.friendChat).toHaveBeenCalledWith("family", "child", friendChatId, "Зірочка", "Ліра", "f", "Чому до полюса ближче?");
    expect(m.chat).not.toHaveBeenCalled();
  });
});


describe("voice stage authorization", () => {
  it("does not transcribe a target archived before the turn", async () => {
    m.access.mockRejectedValue(new Error("voice_lesson_unavailable"));
    await expect(voiceTurn(actor, id, audio)).rejects.toThrow("voice_lesson_unavailable");
    expect(m.stt).not.toHaveBeenCalled(); expect(m.context).not.toHaveBeenCalled();
  });
  it("does not hydrate or answer a lesson removed during transcription", async () => {
    m.access.mockResolvedValueOnce({ subjectId: context.subjectId, topicId: context.topicId }).mockRejectedValue(new Error("voice_lesson_unavailable"));
    await expect(voiceTurn(actor, id, audio)).rejects.toThrow("voice_lesson_unavailable");
    expect(m.context).not.toHaveBeenCalled(); expect(m.chat).not.toHaveBeenCalled();
  });
  it("rejects a changed subject/topic between paid stages", async () => {
    m.access.mockResolvedValueOnce({ subjectId: "different", topicId: "other" });
    await expect(voiceTurn(actor, id, audio)).rejects.toThrow("voice_expired");
    expect(m.chat).not.toHaveBeenCalled();
  });
  it("suppresses audio if navigation or stop wins while TTS runs", async () => {
    m.read.mockResolvedValueOnce(lease).mockResolvedValueOnce(lease).mockResolvedValueOnce(lease).mockResolvedValueOnce(lease).mockRejectedValue(new Error("voice_expired"));
    expect(await voiceTurn(actor, id, audio)).toMatchObject({ audio: null, endConversation: true, endReason: "inactive" });
    expect(m.tts).toHaveBeenCalledTimes(1);
  });
  it("suppresses audio if the lesson is archived while TTS runs", async () => {
    m.access.mockResolvedValueOnce({ subjectId: context.subjectId, topicId: context.topicId })
      .mockResolvedValueOnce({ subjectId: context.subjectId, topicId: context.topicId })
      .mockResolvedValueOnce({ subjectId: context.subjectId, topicId: context.topicId })
      .mockResolvedValueOnce({ subjectId: context.subjectId, topicId: context.topicId })
      .mockRejectedValue(new Error("voice_lesson_unavailable"));
    expect(await voiceTurn(actor, id, audio)).toMatchObject({ audio: null, endConversation: true, endReason: "inactive" });
  });
  it("does not start a paid tutor reply after stop during deferred lesson hydration", async () => {
    let resolveContext!: (value: typeof context) => void;
    const delayedContext = new Promise<typeof context>(resolve => { resolveContext = resolve; });
    m.context.mockReturnValue(delayedContext);
    const running = voiceTurn(actor, id, audio);
    const rejected = expect(running).rejects.toThrow("voice_expired");
    await vi.waitFor(() => expect(m.context).toHaveBeenCalledOnce());
    m.read.mockRejectedValue(new Error("voice_expired"));
    resolveContext(context);
    await rejected;
    expect(m.chat).not.toHaveBeenCalled(); expect(m.tts).not.toHaveBeenCalled();
    expect(m.release).toHaveBeenCalled();
  });
  it("still honors budget hard stop before a paid stage", async () => {
    m.budget.mockResolvedValue("hard_stop");
    await expect(voiceTurn(actor, id, audio)).rejects.toThrow("voice_budget");
    expect(m.stt).not.toHaveBeenCalled();
  });
});

it("hands off to exact prepared library audio and stops listening before book playback", async () => {
  m.chat.mockResolvedValue({ ...answer, content: "Знайшла готове аудіо.", libraryLink: { href: "/audiobooks/11111111-1111-4111-8111-111111111111", label: "Слухати книгу" } });
  const result = await voiceTurn(actor, id, audio); expect(result).toMatchObject({ endConversation: true, endReason: "inactive", message: { libraryLink: { label: "Слухати книгу" } } });
  expect(m.tts.mock.calls[0]![1].text).toBe("Знайшла готове аудіо.");
});

const deckMocks = vi.hoisted(() => ({ location: vi.fn(), reserve: vi.fn() }));
vi.mock("@/server/lesson-hub/tutor/context", () => ({ resolveDeckLocation: deckMocks.location }));
vi.mock("@/server/lesson-hub/tutor/claim", () => ({ claimTutorTurn: deckMocks.reserve }));

describe("T12 · narrated deck voice", () => {
  const slide = { kind: "deck", deckId: id, slide: 1, contentVersion: "a".repeat(64) };
  const scoped = { ...lease, target: { ...slide, voiceId: TUTOR_VOICE.f, boundTopicId: "earth", boundSubjectId: "geography" } };
  beforeEach(() => {
    m.claim.mockResolvedValue(scoped);
    m.read.mockResolvedValue(scoped);
    deckMocks.location.mockResolvedValue({ status: "ok", thread: { kind: "subject_topic", subjectId: "geography", topicId: "earth" }, stepContext: "Slide two" });
    deckMocks.reserve.mockResolvedValue(true);
  });
  it("overlaps independent checks but waits for the live lease before transcription", async () => {
    let resume!: () => void;
    m.read.mockReturnValueOnce(new Promise(resolve => { resume = () => resolve(scoped); }));
    const turn = voiceTurn(actor, id, audio, id);
    await vi.waitFor(() => expect(deckMocks.location).toHaveBeenCalledOnce());
    expect(m.budget).toHaveBeenCalledOnce();
    expect(m.stt).not.toHaveBeenCalled();
    resume();
    await turn;
    expect(m.read).toHaveBeenCalledTimes(6);
    expect(deckMocks.location).toHaveBeenCalledTimes(6);
    expect(m.budget).toHaveBeenCalledTimes(6);
    expect(m.tts).toHaveBeenCalledOnce();
  });

  it("rejects a different live slide even in the same topic", async () => {
    m.read.mockResolvedValueOnce({ ...scoped, target: { ...scoped.target, slide: 2 } });
    await expect(voiceTurn(actor, id, audio, id)).rejects.toThrow("voice_expired");
    expect(m.stt).not.toHaveBeenCalled();
    expect(m.release).toHaveBeenCalledOnce();
  });

  it("opens the topic thread and passes only server-resolved slide content", async () => {
    await manageVoice(actor, { target: slide });
    expect(m.topicChat).toHaveBeenCalledWith("family", "child", "geography", "earth");
    await voiceTurn(actor, id, audio, id);
    expect(deckMocks.reserve).toHaveBeenCalledWith(expect.anything(), "child", id);
    expect(m.chat.mock.calls[0]!.at(-1)).toMatchObject({ voice: true, stepContext: "Slide two" });
  });
  it.each(["unpublished", "changed"])("stops before the paid answer and before speech when the lesson is %s mid-turn", async how => {
    const ok = { status: "ok", thread: { kind: "subject_topic", subjectId: "geography", topicId: "earth" }, stepContext: "Slide two" };
    const gone = how === "changed" ? { status: "content_changed" } : null;
    m.stt.mockImplementation(async () => { deckMocks.location.mockResolvedValue(gone); return { result: "Чому?", audioSeconds: 2 }; });
    await expect(voiceTurn(actor, id, audio, id)).rejects.toThrow(how === "changed" ? "voice_content_changed" : "voice_expired");
    expect(m.chat).not.toHaveBeenCalled();
    deckMocks.location.mockResolvedValue(ok);
    m.stt.mockResolvedValue({ result: "Чому?", audioSeconds: 2 });
    m.chat.mockImplementation(async () => { deckMocks.location.mockResolvedValue(gone); return answer; });
    expect(await voiceTurn(actor, id, audio, id)).toMatchObject({ message: answer, audio: null, endConversation: true });
    expect(m.tts).not.toHaveBeenCalled();
  });
  it("talks in the lesson's own chat when it has no topic, and stops once it gets one", async () => {
    const own = { ...lease, target: { ...scoped.target, boundTopicId: null } };
    m.claim.mockResolvedValue(own); m.read.mockResolvedValue(own); m.deckChat.mockResolvedValue("deck-chat");
    deckMocks.location.mockResolvedValue({ status: "ok", thread: { kind: "deck", subjectId: "geography", deckId: id, title: "Космос" }, stepContext: "Slide two" });
    await manageVoice(actor, { target: slide });
    expect(m.topicChat).not.toHaveBeenCalled();
    expect(m.create.mock.calls[0]!.slice(2)).toEqual(["deck-chat", { ...slide, boundTopicId: null, boundSubjectId: "geography", voiceId: TUTOR_VOICE.f }]);
    await voiceTurn(actor, id, audio, id);
    expect(m.chat.mock.calls[0]!.slice(7)).toEqual([null, "Космос", expect.any(String), undefined, { voice: true, deck: { id, title: "Космос" }, stepContext: "Slide two" }]);
    deckMocks.location.mockResolvedValue({ status: "ok", thread: { kind: "subject_topic", subjectId: "geography", topicId: "earth" } });
    await expect(voiceTurn(actor, id, audio, id)).rejects.toThrow("voice_expired");
  });
  it("records deck turn reservation as access time without starting duplicate paid stages", async () => {
    const { voiceTiming } = await import("./timing");
    let tick = 0;
    const timing = voiceTiming(() => tick++);
    deckMocks.reserve.mockResolvedValue(false);
    await expect(voiceTurn(actor, id, audio, id, timing)).rejects.toThrow("voice_duplicate");
    expect(timing.header()).toMatch(/^access;dur=3\.0, release;dur=1\.0, total;dur=[0-9.]+$/);
    expect(m.stt).not.toHaveBeenCalled(); expect(m.chat).not.toHaveBeenCalled(); expect(m.tts).not.toHaveBeenCalled();
    expect(m.release).toHaveBeenCalledOnce();
  });
  it("does not transcribe a duplicate or a request without a turn id", async () => {
    deckMocks.reserve.mockResolvedValue(false);
    await expect(voiceTurn(actor, id, audio, id)).rejects.toThrow("voice_duplicate");
    await expect(voiceTurn(actor, id, audio)).rejects.toThrow();
    expect(m.stt).not.toHaveBeenCalled();
    expect(m.release).toHaveBeenCalledTimes(2);
  });
  it("refuses a changed version, lost topic or moved lesson before transcription", async () => {
    deckMocks.location.mockResolvedValueOnce({ status: "content_changed" })
      .mockResolvedValueOnce({ status: "ok", thread: { kind: "deck" } })
      .mockResolvedValueOnce({ status: "ok", thread: { kind: "subject_topic", subjectId: "geography", topicId: "other" } });
    await expect(voiceTurn(actor, id, audio, id)).rejects.toThrow("voice_content_changed");
    await expect(voiceTurn(actor, id, audio, id)).rejects.toThrow("voice_expired");
    await expect(voiceTurn(actor, id, audio, id)).rejects.toThrow("voice_expired");
    expect(m.stt).not.toHaveBeenCalled();
    expect(deckMocks.reserve).not.toHaveBeenCalled();
  });
});

it("reports per-turn numeric phases even if synthesis fails, without conversation data", async () => {
  const { voiceTiming } = await import("./timing");
  let tick = 0;
  const timing = voiceTiming(() => tick++);
  m.tts.mockRejectedValueOnce(new Error("private"));
  expect(await voiceTurn(actor, id, audio, undefined, timing)).toMatchObject({ message: answer, audio: null });
  expect(timing.header()).toBe("access;dur=6.0, stt;dur=1.0, context;dur=2.0, reply;dur=1.0, tts;dur=1.0, release;dur=1.0, total;dur=25.0");
  expect(voiceTiming(() => 0).header()).toBe("total;dur=0.0");
});
