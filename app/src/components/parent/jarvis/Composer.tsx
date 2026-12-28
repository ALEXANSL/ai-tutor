"use client";
import { parentInput } from "@/app/parent/ui";
import type { useDictation } from "./useVoice";

const round = "flex size-12 flex-none items-center justify-center rounded-full disabled:opacity-50";

export const joined = (draft: string, said: string) => (draft.trim() ? `${draft.trimEnd()} ${said}` : said.charAt(0).toLocaleUpperCase("uk") + said.slice(1));

/** Only an explicit conversation action may start hands-free mode. Dictated text is never sent by itself. */
export function Composer({ text, onText, onSend, disabled, sending, placeholder, voice, onTalk, before, autoFocus, name, noSend }: {
  text: string; onText: (text: string) => void; onSend: () => void; disabled?: boolean; sending?: boolean; placeholder: string;
  onTalk?: () => void;
  voice: ReturnType<typeof useDictation>; before?: React.ReactNode; autoFocus?: boolean; name?: string;
  /** The form below has its own main button. */
  noSend?: boolean;
}) {
  const talk = !voice.listening && !text.trim() ? onTalk : undefined;
  const ready = !noSend && text.trim().length > 0 && !disabled && !sending;
  return (
    <div>
      <div className="flex items-end gap-2">
        {before}
        <textarea name={name} aria-label="Повідомлення асистенту" placeholder={placeholder} value={text} maxLength={8000} rows={1} autoFocus={autoFocus} disabled={sending}
          onChange={event => onText(event.target.value)}
          onKeyDown={event => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && ready) { event.preventDefault(); onSend(); } }}
          className={`${parentInput} field-sizing-content max-h-40 min-h-12 min-w-0 flex-1 resize-none rounded-3xl px-4 py-3 text-[16px]`} />
        {voice.available && <button type="button" aria-pressed={voice.listening} aria-label={voice.listening ? "Завершити диктування" : talk ? "Почати голосову розмову" : "Надиктувати текст"} disabled={sending} onClick={talk ?? voice.toggle}
          className={`${round} ${voice.listening ? "bg-p-danger text-white" : "border border-p-line"}`}>{voice.listening ? <Icon d="M7 7h10v10H7z" fill /> : <Icon d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4" />}</button>}
        {!noSend && <button type="button" aria-label="Надіслати" disabled={!ready} onClick={onSend} className={`${round} bg-p-primary text-white`}><Icon d="M12 19V5M6 11l6-6 6 6" /></button>}
      </div>
      {voice.listening && <p role="status" className="mt-1.5 text-[13px] text-p-muted wrap-anywhere">{voice.heard || "Слухаю. Розпізнає браузер, надішлеш сам."}</p>}
      {voice.problem && <p role="alert" className="mt-1.5 text-[13px] font-bold text-p-danger">{voice.problem}</p>}
    </div>
  );
}

export function Icon({ d, fill }: { d: string; fill?: boolean }) {
  return <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}
