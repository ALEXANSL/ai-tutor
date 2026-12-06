import { Vohnyk } from "@/components/brand/Vohnyk";
import { uk } from "@/i18n/uk";

/** Logo + wordmark (brand book v1): the same mark in the child app and the parent cabinet. */
export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <Vohnyk sparks={false} className={`${compact ? "h-8 w-8" : "h-9 w-9"} flex-none`} />
      <span className="leading-tight">
        <b className="block font-display text-[17px] font-extrabold tracking-tight whitespace-nowrap">
          <span className="text-[#FF7A50]">AI</span>-TUTOR
        </b>
        {!compact && <span className="block text-xs opacity-70">{uk.app.name}</span>}
      </span>
    </span>
  );
}
