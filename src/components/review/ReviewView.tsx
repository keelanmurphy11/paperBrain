"use client";

import { useMemo, useState } from "react";
import { MobileBackHeader } from "@/components/layout/MobileBackHeader";
import { REVIEW_ACTION } from "@/components/review/NoteReviewBar";
import { NoteListSkeleton } from "@/components/ui/Skeletons";
import { useAppNav } from "@/hooks/use-app-nav";
import { useNotes } from "@/hooks/use-notes";
import { useSetReviewed, useToReview } from "@/hooks/use-review";
import { formatNoteDate } from "@/lib/format";
import { HOME_PATH } from "@/lib/navigation";
import { getNotePreview } from "@/lib/notes";
import type { ToReview } from "@/lib/review/review-api";
import type { NoteSummary } from "@/types";

type Row = { item: ToReview; note: NoteSummary; reviewed: boolean };

export function ReviewView() {
  const { goBack } = useAppNav();
  const review = useToReview();
  const { data: notes } = useNotes();
  // Rows marked on this visit stay in place, so a slip can be undone
  const [marked, setMarked] = useState<ToReview[]>([]);

  const rows = useMemo(() => {
    const byId = new Map(notes?.map((note) => [note.id, note]));
    const waiting = review.data ?? [];
    const reviewed = marked.filter(
      (item) => !waiting.some((other) => other.note_id === item.note_id)
    );
    return [...waiting, ...reviewed]
      .sort((a, b) => b.added_at.localeCompare(a.added_at))
      .flatMap((item): Row[] => {
        const note = byId.get(item.note_id);
        return note ? [{ item, note, reviewed: reviewed.includes(item) }] : [];
      });
  }, [notes, review.data, marked]);

  const left = rows.filter((row) => !row.reviewed).length;
  const loading = !notes || review.isPending;

  return (
    <section className="flex h-full min-h-0 w-full flex-col bg-surface">
      <header className="shrink-0 border-b border-border-subtle pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="min-h-11 px-2 md:hidden">
          <MobileBackHeader onBack={() => goBack(HOME_PATH)} label="Folders" />
        </div>
        <div className="px-4 pb-4 pt-1 md:px-6 md:pb-5 md:pt-5">
          <h1 className="text-title tracking-tight text-foreground">To review</h1>
          <p className="mt-1 text-sm text-muted">
            {loading || left === 0
              ? "Notes Gemini writes wait here until you have read them."
              : left === 1
                ? "1 note with new AI content"
                : `${left} notes with new AI content`}
          </p>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-28 md:pb-10">
        {review.isError && !review.data ? (
          <p role="alert" className="px-4 py-5 text-sm text-danger md:px-6">
            Couldn’t load the list. Check your connection and reopen this page.
          </p>
        ) : loading ? (
          <NoteListSkeleton />
        ) : rows.length === 0 ? (
          <p className="px-4 py-5 text-sm text-muted md:px-6">Nothing to review.</p>
        ) : (
          <ul className="max-w-3xl divide-y divide-border-subtle">
            {rows.map((row) => (
              <ReviewRow
                key={row.note.id}
                row={row}
                onMarked={(item) =>
                  setMarked((items) => [
                    ...items.filter((other) => other.note_id !== item.note_id),
                    item,
                  ])
                }
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function ReviewRow({
  row: { item, note, reviewed },
  onMarked,
}: {
  row: Row;
  onMarked: (item: ToReview) => void;
}) {
  const { openNote } = useAppNav();
  const setReviewed = useSetReviewed();
  const title = note.title.trim() || "Untitled";

  return (
    <li className="flex items-center gap-2 pr-2 md:pr-4">
      <button
        type="button"
        onClick={() => openNote(note.id)}
        className="min-w-0 flex-1 px-4 py-3.5 text-left transition-colors duration-fast ease-out hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/30 md:px-6"
      >
        <span
          className={`block truncate text-[15px] font-medium tracking-tight ${reviewed ? "text-muted" : "text-foreground"}`}
        >
          {title}
        </span>
        <span className="mt-0.5 block truncate text-[13px] text-muted">
          {[item.show_name, `Added ${formatNoteDate(item.added_at)}`].filter(Boolean).join(" · ")}
        </span>
        {reviewed ? null : (
          <span className="mt-1 line-clamp-2 text-[13px] leading-snug text-muted">
            {getNotePreview(note.preview, 200)}
          </span>
        )}
      </button>
      <button
        type="button"
        disabled={setReviewed.isPending}
        aria-label={`${reviewed ? "Put back" : "Mark reviewed"}: ${title}`}
        onClick={() => {
          if (!reviewed) onMarked(item);
          setReviewed.mutate({ noteId: note.id, reviewed: !reviewed });
        }}
        className={REVIEW_ACTION}
      >
        {reviewed ? "Put back" : "Mark reviewed"}
      </button>
    </li>
  );
}
