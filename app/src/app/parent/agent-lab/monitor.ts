import type { Source } from "./research";

// The caller supplies reviewed sources and a reader. No URL, credentials or
// instructions come from course text. Failed reads remain due for retry.
export async function monitor(
  rows: Source[],
  day: number,
  read: (publisher: string, lesson: string) => Promise<string>,
) {
  return Promise.all(
    rows.map(async (row) => {
      if (row.observed && day >= row.checked && day - row.checked < row.interval) return row;
      try {
        const revision = (await read(row.publisher, row.lesson)).trim();
        if (!revision) throw new Error("Missing revision");
        return { ...row, observed: revision, checked: day };
      } catch {
        return { ...row, observed: null };
      }
    }),
  );
}
