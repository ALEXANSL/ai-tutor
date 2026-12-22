"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { AutoCover } from "@/components/brand/AutoCover";
import { subjectBrand } from "@/lib/subject-brand";

/** A shelf can contain hundreds of titles. Request only near-visible artwork. */
export function LibraryPreview({ src, subject, wide }: { src: string; subject?: string; wide: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    if (!window.IntersectionObserver) {
      const timer = setTimeout(() => setVisible(true), 0);
      return () => clearTimeout(timer);
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "120px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const { color } = subjectBrand(subject ?? null);
  return <div ref={box} aria-hidden="true" className={`relative isolate overflow-hidden ${wide ? "aspect-video" : "aspect-[4/5]"}`}
    style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${color} 14%, white), color-mix(in srgb, ${color} 30%, white))` }}>
    {!ready && <AutoCover subjectName={subject ?? null} />}
    {visible && !failed && <div className={`absolute ${wide ? "inset-0" : "inset-3 sm:inset-5"}`}>
      <Image unoptimized fill src={src} alt="" draggable={false} onLoad={() => setReady(true)} onError={() => setFailed(true)}
        className={`object-contain motion-safe:transition-all motion-safe:duration-300 motion-safe:group-hover:scale-[1.025] ${ready ? "opacity-100" : "opacity-0"} ${wide ? "" : "drop-shadow-lg"}`} />
    </div>}
    {wide && <span className="absolute bottom-2 right-2 grid size-9 place-items-center rounded-full bg-black/70 text-white ring-1 ring-white/60">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M7 4v16l13-8z" /></svg>
    </span>}
  </div>;
}
