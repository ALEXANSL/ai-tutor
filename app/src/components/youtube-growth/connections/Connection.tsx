"use client";
import type { ConnectionView, Kind } from "@/lib/youtube-growth/contracts";
import { Note, mainButton } from "../ui";

/** A plain form: the server answers with a redirect to Google. */
export function ConnectForm({ kind, label }: { kind: Kind; label: string }) {
  return <form method="post" action={`/api/parent/youtube-growth/${kind}/connect`}><button className={mainButton}>{label}</button></form>;
}

const TEXT: Record<Exclude<ConnectionView["state"], "connected">, { tone: "info" | "bad"; title: string; text: string; button: string | null }> = {
  off: { tone: "info", title: "Аналітику вимкнено", text: "Функція ще не відкрита. Публікація уроків працює як завжди.", button: null },
  no_channel: { tone: "info", title: "Канал ще не підключено", text: "Спершу підключи сам канал у «Майстерні YouTube», а потім повернись сюди.", button: null },
  not_connected: { tone: "info", title: "Немає джерела", text: "Канал ще не підключено до аналітики. У вікні Google вибери саме цей канал і постав обидві позначки. Застосунок лише читатиме статистику: він не зможе нічого змінити чи викласти.", button: "Підключити аналітику" },
  needs_auth: { tone: "bad", title: "Google просить увійти ще раз", text: "Доступ до статистики закінчився. Публікація уроків працює окремо.", button: "Увійти знову" },
  wrong_channel: { tone: "bad", title: "Канал змінився", text: "Аналітику підключено до іншого каналу, ніж той, на який ідуть уроки. Щоб не змішати числа, їх не показано. Підключи аналітику ще раз.", button: "Вибрати канал знову" },
};
/** Why there are no numbers, and the way out of it. Null when the channel is connected. */
export function ConnectionNote({ connection }: { connection: ConnectionView }) {
  if (connection.state === "connected") return null;
  const { tone, title, text, button } = TEXT[connection.state];
  return <Note tone={tone} title={title} action={button && connection.canManage ? <ConnectForm kind={connection.kind} label={button} /> : undefined}>
    {text}{button && !connection.canManage && " Зробити це можна, увійшовши своїм акаунтом Google, не з режиму тата."}
  </Note>;
}
