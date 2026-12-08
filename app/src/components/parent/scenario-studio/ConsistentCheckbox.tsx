"use client";
import { useEffect, useRef, useState } from "react";

/** «Однаковий стиль усіх серій»: on by default for cartoons; follows the kind chosen above until the parent ticks it by hand. */
export function ConsistentCheckbox({ initial, followKind }: { initial: boolean; followKind: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [checked, setChecked] = useState(initial);
  const [touched, setTouched] = useState(!followKind);
  useEffect(() => {
    const form = ref.current?.form;
    if (!form || touched) return;
    const onChange = (event: Event) => {
      const target = event.target as HTMLInputElement;
      if (target.name === "kind") setChecked(target.value === "cartoon");
    };
    form.addEventListener("change", onChange);
    return () => form.removeEventListener("change", onChange);
  }, [touched]);
  return <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border border-p-line p-4 has-[:checked]:border-p-primary">
    <input ref={ref} type="checkbox" name="consistent" value="1" checked={checked} onChange={e => { setChecked(e.target.checked); setTouched(true); }} className="mt-1 size-5" />
    <span><strong className="block text-sm">Однаковий стиль усіх серій</strong>
      <span className="text-xs text-p-muted">Ті самі персонажі й вигляд, той самий оповідач, тон і будова серії (вступ, постійні елементи, кінцівка). Радимо для мультфільмів і серій з одним ведучим. Вимкни, якщо кожна серія має бути своєю.</span></span>
  </label>;
}
