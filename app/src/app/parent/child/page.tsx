import { SectionTabs } from "@/components/parent/SectionTabs";
import { parentSetPersonaEditableAction } from "@/app/actions/parent";
import { pauseLearningRulesAction } from "@/app/actions/learning-rules";
import { ParentNicknameForm, ParentTutorNameForm } from "@/components/parent/ChildProfileForms";
import { LearningRulesForm } from "@/components/parent/LearningRulesForm";
import { TutorAvatar } from "@/components/TutorAvatar";
import { uk } from "@/i18n/uk";
import { requireParentAccess } from "@/server/auth/guards";
import { forFamily } from "@/server/db/family-scope";
import type { ChildProfileRow } from "@/server/db/types";
import { canChildEdit } from "@/server/persona/plan";
import { schoolToday } from "@/lib/eschool";
import { RULE_NAMES } from "@/lib/lesson-hub/rules";
import { learningRules } from "@/server/lesson-hub/rules";
import { loadParentSettings } from "@/server/persona/service";
import { listSubjectsOverview } from "@/server/subjects/queries";
import { PageTitle, Panel, parentButton } from "../ui";

/** Child profile (mockup 13, S0 part): nickname, tutor persona, PM-23 switch. */
export default async function ParentChildPage() {
  const { familyId } = await requireParentAccess();
  const scope = forFamily(familyId);
  const [{ data: profile }, settings, rules, subjects] = await Promise.all([
    scope.select("child_profile").limit(1).maybeSingle<ChildProfileRow>(),
    loadParentSettings(scope),
    // Unread rules must not look like «nothing is set»: saving over them would lose them.
    learningRules(familyId).catch(() => null),
    listSubjectsOverview(familyId),
  ]);
  const paused = rules?.offOn === schoolToday();
  const anyRule = !!rules && [rules.all, ...Object.values(rules.subjects)].some(set => RULE_NAMES.some(name => set[name]));
  const t = uk.parent.child;
  const editable = canChildEdit(settings.persona_child_editable, "name");

  return (
    <>
      <SectionTabs section="family" />
      <PageTitle>{t.title}</PageTitle>
      {!profile ? (
        <Panel>
          <p className="text-p-muted">{t.notOnboarded}</p>
        </Panel>
      ) : (
        <>
          <Panel title={t.basics}>
            <ParentNicknameForm nickname={profile.nickname} />
          </Panel>
          <Panel title={t.tutorTitle}>
            <div className="flex flex-wrap gap-6">
              <div className="flex flex-col items-center gap-2">
                <TutorAvatar size="md" state="listening" />
              </div>
              <div className="flex min-w-[240px] flex-1 flex-col gap-4">
                <ParentTutorNameForm
                  options={settings.tutor_name_options}
                  current={profile.tutor_name}
                  currentGender={profile.tutor_name_gender}
                />
                <dl className="text-[13px]">
                  <div className="flex justify-between gap-3 border-b border-p-line py-2">
                    <dt className="text-p-muted">{t.voice}</dt>
                    <dd className="text-right font-bold">{t.voiceDefault}</dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-p-muted">{t.avatar}</dt>
                    <dd className="text-right font-bold">{t.avatarDefault}</dd>
                  </div>
                </dl>
                <form action={parentSetPersonaEditableAction} className="flex flex-wrap items-center gap-3">
                  <label className="flex min-h-11 flex-1 items-center gap-2.5 text-[14px]">
                    <input type="checkbox" name="editable" defaultChecked={editable} className="h-5 w-5 accent-[var(--p-primary)]" />
                    {t.editableLabel}
                  </label>
                  <button type="submit" className={parentButton}>
                    {t.save}
                  </button>
                </form>
              </div>
            </div>
          </Panel>
          <Panel id="rules" title="Правила перед готовою домашньою роботою">
            <p className="mb-3 text-[14px] text-p-muted">
              Що дитина має зробити, перш ніж репетитор підготує готову роботу. Урок, діалог, пояснення й перевірка
              спроби відкриті завжди. Якщо крок неможливий, наприклад у теми немає презентації чи питань, він не вимагається.
            </p>
            {!rules ? (
              <p role="alert" className="text-[14px] text-p-danger">Не вдалося прочитати правила. Онови сторінку.</p>
            ) : (
              <>
                {(anyRule || paused) && (
                  <form action={pauseLearningRulesAction} className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-p-line p-3">
                    <p className="min-w-0 flex-1 text-[14px]">{paused ? "Сьогодні правила не діють. Завтра вони повернуться самі." : "Поспішаєте? Правила можна зняти до кінця дня."}</p>
                    <button type="submit" name="pause" value={paused ? "off" : "on"} className="min-h-11 rounded-xl border border-p-line px-4 text-[14px] font-bold">
                      {paused ? "Повернути зараз" : "Сьогодні без правил"}
                    </button>
                  </form>
                )}
                <LearningRulesForm rules={rules} subjects={subjects.filter(subject => subject.active).map(({ id, name }) => ({ id, name }))} />
              </>
            )}
          </Panel>
        </>
      )}
    </>
  );
}
