import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { listSessions } from "@/server/brainstorm/service";
import { NewBrainstormForm } from "@/components/parent/brainstorm/NewBrainstormForm";
import { STATE_LABEL } from "@/components/parent/brainstorm/labels";
import { money, type BrainstormState } from "@/lib/brainstorm";
import { PageTitle, Panel } from "../ui";

export const dynamic = "force-dynamic";

/** D-152: «Мозковий штурм ШІ» — Claude, ChatGPT and Gemini discuss Alex's question in rounds. */
export default async function BrainstormPage() {
  const { familyId } = await requireParentAccess();
  const sessions = await listSessions(familyId).catch(() => []);
  return (
    <>
      <PageTitle>Мозковий штурм ШІ</PageTitle>
      <Panel title="Нове обговорення">
        <p className="mb-3 text-[13px] text-p-muted">
          Claude, ChatGPT і Gemini обговорюють ваше питання між собою раундами. Після кожних N раундів — пауза для вашого коментаря; якщо всі троє дійшли згоди раніше, обговорення зупиняється саме й показує підсумок. Орієнтовно $0,10–0,25 за раунд; ліміт однієї сесії — $3 (далі лише з вашого дозволу).
        </p>
        <NewBrainstormForm />
      </Panel>
      <Panel title="Попередні обговорення">
        {sessions.length === 0 ? (
          <p className="text-sm text-p-muted">Ще немає жодного обговорення.</p>
        ) : (
          <ul className="divide-y divide-p-line">
            {sessions.map(s => (
              <li key={s.id}>
                <Link href={`/parent/brainstorm/${s.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{s.question}</span>
                  <span className="text-[12px] text-p-muted">
                    {STATE_LABEL[s.state as BrainstormState] ?? s.state} · раундів: {Number(s.round) || 0} · {money(Number(s.cost) || 0)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
