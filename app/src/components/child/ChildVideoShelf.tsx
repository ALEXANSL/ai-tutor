"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { VideoLessonButton } from "./VideoLessonButton";
import { VIDEO_CATEGORIES, youtubeEmbed, type ChildVideoItem, type VideoCategory } from "@/lib/video-library";

const chip = "inline-flex min-h-11 items-center gap-1.5 rounded-full border-2 px-4 text-sm font-bold";
const on = `${chip} border-primary bg-primary text-white`;
const off = `${chip} border-line bg-surface`;

/** D-170 «Відеотека»: one tap on a category, one on a subject, and the child sees only those videos. */
export function ChildVideoShelf({ items, initialCategory, initialGroup }: { items: ChildVideoItem[]; initialCategory?: string; initialGroup?: string }) {
  const [category, setCategory] = useState<VideoCategory | "all">(initialCategory && initialCategory in VIDEO_CATEGORIES ? initialCategory as VideoCategory : "all");
  const [group, setGroup] = useState(initialGroup ?? "");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const url = new URL(window.location.href);
    if (category === "all") url.searchParams.delete("c"); else url.searchParams.set("c", category);
    if (group) url.searchParams.set("s", group); else url.searchParams.delete("s");
    window.history.replaceState(window.history.state, "", url);
  }, [category, group]);
  const categories = (Object.keys(VIDEO_CATEGORIES) as VideoCategory[]).map(key => [key, items.filter(item => item.category === key).length] as const).filter(([, count]) => count > 0);
  const inCategory = category === "all" ? items : items.filter(item => item.category === category);
  const groups = useMemo(() => [...new Map(inCategory.map(item => [item.groupId, item.group])).entries()], [inCategory]);
  const activeGroup = groups.some(([id]) => id === group) ? group : "";
  const needle = query.trim().toLocaleLowerCase("uk");
  const shown = inCategory.filter(item => (!activeGroup || item.groupId === activeGroup) && (!needle || `${item.title} ${item.group}`.toLocaleLowerCase("uk").includes(needle)));

  if (!items.length) return <p className="rounded-2xl border border-line bg-surface p-6 text-muted">Тато ще не додав відео. Коли з’являться відеоуроки, серії чи мультфільми, вони будуть тут.</p>;
  return <div className="space-y-5">
    <div role="group" aria-label="Що дивитись" className="flex flex-wrap gap-2">
      <button type="button" aria-pressed={category === "all"} className={category === "all" ? on : off} onClick={() => { setCategory("all"); setGroup(""); }}>Усе ({items.length})</button>
      {categories.map(([key, count]) => <button key={key} type="button" aria-pressed={category === key} className={category === key ? on : off} onClick={() => { setCategory(key); setGroup(""); }}>{VIDEO_CATEGORIES[key]} ({count})</button>)}
    </div>
    {groups.length > 1 && <div role="group" aria-label="Предмет, курс або серія" className="flex flex-wrap gap-2">
      <button type="button" aria-pressed={!activeGroup} className={!activeGroup ? on : off} onClick={() => setGroup("")}>Усі</button>
      {groups.map(([id, name]) => <button key={id} type="button" aria-pressed={activeGroup === id} className={activeGroup === id ? on : off} onClick={() => setGroup(id)}>{name}</button>)}
    </div>}
    {items.length > 8 && <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Знайти відео за назвою" aria-label="Знайти відео за назвою" className="min-h-12 w-full max-w-md rounded-2xl border-2 border-line bg-surface px-4 text-base" />}
    {shown.length ? <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{shown.map(item => <li key={item.id} className="flex flex-col justify-between gap-3 rounded-2xl border border-line bg-surface p-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-wide text-primary">{item.group}{item.note ? ` · ${item.note}` : ""}</p>
        <p className="mt-1 text-[17px] font-bold leading-snug">{item.title}</p>
      </div>
      <div>{item.source === "file" ? <VideoLessonButton topicId="" videoId={item.id} title={item.title} label="▶ Дивитись" /> : <LinkVideo url={item.url!} title={item.title} />}</div>
    </li>)}</ul> : <p role="status" className="text-muted">Тут поки нічого немає. Обери іншу категорію.</p>}
  </div>;
}

/** A finished episode is a link: YouTube plays inside the app, any other site opens in a new tab. */
function LinkVideo({ url, title }: { url: string; title: string }) {
  const embed = youtubeEmbed(url);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open]);
  const button = "inline-flex min-h-12 items-center rounded-2xl bg-primary px-5 text-base font-bold text-white";
  if (!embed) return <a href={url} target="_blank" rel="noopener noreferrer" className={button}>▶ Дивитись</a>;
  return <>
    <button type="button" className={button} onClick={() => { document.querySelectorAll<HTMLMediaElement>("audio,video").forEach(media => media.pause()); setOpen(true); }}>▶ Дивитись</button>
    {open && createPortal(<div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-2 sm:p-4" onClick={() => setOpen(false)}>
      <div onClick={event => event.stopPropagation()} className="w-full max-w-4xl overflow-hidden rounded-2xl bg-bg">
        <div className="flex items-center justify-between gap-3 border-b border-line p-3"><h2 className="min-w-0 text-base font-bold">{title}</h2><button type="button" autoFocus onClick={() => setOpen(false)} className="min-h-12 shrink-0 rounded-full border-2 border-line bg-surface px-4 font-bold">✕ Закрити</button></div>
        <div className="aspect-video w-full bg-black"><iframe src={embed} title={title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="h-full w-full" /></div>
      </div>
    </div>, document.body)}
  </>;
}
