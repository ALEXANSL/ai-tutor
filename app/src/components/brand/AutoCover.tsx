import { SubjectIcon } from "@/components/brand/SubjectIcon";
import { Vohnyk } from "@/components/brand/Vohnyk";
import { subjectBrand } from "@/lib/subject-brand";

/**
 * Cover for a material that has no picture yet (audit 2026-12-03, finding 8):
 * the subject colour, its white icon and Вогник — no emoji, no random hue.
 */
export function AutoCover({ subjectName }: { subjectName: string | null }) {
  const { icon, color } = subjectBrand(subjectName);
  return (
    <div
      data-auto-cover
      className="relative flex h-full w-full items-center justify-center overflow-hidden"
      style={{ background: `linear-gradient(135deg, ${color} 0%, color-mix(in srgb, ${color} 55%, #FAF6EF) 100%)` }}
    >
      <span aria-hidden className="absolute -right-6 -bottom-10 h-32 w-32 rounded-full bg-white/15" />
      <span aria-hidden className="absolute -top-8 -left-8 h-24 w-24 rounded-full bg-white/10" />
      <SubjectIcon icon={icon} color="rgba(255,255,255,0.18)" className="h-14 w-14 sm:h-20 sm:w-20" />
      <Vohnyk sparks={false} className="absolute right-3 bottom-2 h-9 w-9 sm:h-12 sm:w-12" />
    </div>
  );
}
