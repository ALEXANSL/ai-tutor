/** Instant feedback after a menu click while the section loads (menu links are not prefetched). */
export default function ParentLoading() {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 py-10 text-p-muted">
      <span aria-hidden="true" className="h-5 w-5 animate-spin rounded-full border-2 border-p-line border-t-p-primary" />
      Завантаження…
    </div>
  );
}
