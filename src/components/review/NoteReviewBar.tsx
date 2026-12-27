"use client";

import { useState } from "react";
import { useAppNav } from "@/hooks/use-app-nav";
import { useNotes } from "@/hooks/use-notes";
import { useSetReviewed, useToReview } from "@/hooks/use-review";
import type { NoteId } from "@/types";

export const REVIEW_ACTION =
  "inline-flex min-h-11 shrink-0 items-center rounded-lg px-2 text-sm font-medium text-accent transition-colors duration-fast ease-out hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-60";

/** Shown on a note with AI content not yet reviewed, with the way to the next one. */
export function NoteReviewBar({ noteId }: { noteId: NoteId }) {
  const { data: toReview = [] } = useToReview();
  const { data: notes = [] } = useNotes();
  const setReviewed = useSetReviewed();
  const { openNote } = useAppNav();
  const [justReviewed, setJustReviewed] = useState(false);

  const waiting = toReview.some((item) => item.note_id === noteId);
  if (!waiting && !justReviewed) return null;

  const next = toReview.find(
    (item) => item.note_id !== noteId && notes.some((note) => note.id === item.note_id)
  );

  async function mark(reviewed: boolean) {
    try {
      await setReviewed.mutateAsync({ noteId, reviewed });
      setJustReviewed(reviewed);
    } catch {
      // The hook has said so
    }
  }

  return (
    <div className="mb-3 flex min-h-11 items-center gap-1 rounded-lg bg-accent-subtle pl-3 pr-1 text-sm text-foreground">
      <p role="status" className="min-w-0 flex-1 truncate">
        {!justReviewed ? "New AI notes" : next ? "Reviewed" : "Reviewed. That was the last one."}
      </p>
      <button
        type="button"
        disabled={setReviewed.isPending}
        onClick={() => void mark(!justReviewed)}
        className={REVIEW_ACTION}
      >
        {justReviewed ? "Undo" : "Mark reviewed"}
      </button>
      {justReviewed && next ? (
        <button type="button" onClick={() => openNote(next.note_id)} className={REVIEW_ACTION}>
          Next note
        </button>
      ) : null}
    </div>
  );
}
