"use client";

import { Trash2 } from "lucide-react";
import { useCallback, useState } from "react";
import { DeleteForeverDialog } from "@/components/bin/DeleteForeverDialog";
import { MobileBackHeader } from "@/components/layout/MobileBackHeader";
import { REVIEW_ACTION } from "@/components/review/NoteReviewBar";
import { NoteListSkeleton } from "@/components/ui/Skeletons";
import { useAppNav } from "@/hooks/use-app-nav";
import { useBin, useDeleteForever, useRestoreNote } from "@/hooks/use-bin";
import { BIN_DAYS, type BinnedNote } from "@/lib/bin-api";
import { HOME_PATH } from "@/lib/navigation";
import { getNotePreview } from "@/lib/notes";

const DAY = 24 * 60 * 60 * 1000;

function timeLeft(note: BinnedNote): string {
  const end = new Date(note.deleted_at).getTime() + BIN_DAYS * DAY;
  const days = Math.max(1, Math.ceil((end - Date.now()) / DAY));
  return days === 1 ? "1 day left" : `${days} days left`;
}

export function BinView() {
  const { goBack } = useAppNav();
  const bin = useBin();
  const deleteForever = useDeleteForever();
  const [toDelete, setToDelete] = useState<BinnedNote[]>([]);
  const cancelDelete = useCallback(() => setToDelete([]), []);
  const notes = bin.data ?? [];

  return (
    <section className="flex h-full min-h-0 w-full flex-col bg-surface">
      <header className="shrink-0 border-b border-border-subtle pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="min-h-11 px-2 md:hidden">
          <MobileBackHeader onBack={() => goBack(HOME_PATH)} label="Folders" />
        </div>
        <div className="flex items-end gap-3 px-4 pb-4 pt-1 md:px-6 md:pb-5 md:pt-5">
          <div className="min-w-0 flex-1">
            <h1 className="text-title tracking-tight text-foreground">Bin</h1>
            <p className="mt-1 text-sm text-muted">
              Deleted notes stay here for {BIN_DAYS} days.
            </p>
          </div>
          {notes.length > 0 ? (
            <button
              type="button"
              onClick={() => setToDelete(notes)}
              className={REVIEW_ACTION}
            >
              Empty bin
            </button>
          ) : null}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-28 md:pb-10">
        {bin.isError && !bin.data ? (
          <p role="alert" className="px-4 py-5 text-sm text-danger md:px-6">
            Couldn’t load the bin. Check your connection and reopen this page.
          </p>
        ) : bin.isPending ? (
          <NoteListSkeleton />
        ) : notes.length === 0 ? (
          <p className="px-4 py-5 text-sm text-muted md:px-6">The bin is empty.</p>
        ) : (
          <ul className="max-w-3xl divide-y divide-border-subtle">
            {notes.map((note) => (
              <BinRow
                key={note.id}
                note={note}
                onDelete={() => setToDelete([note])}
              />
            ))}
          </ul>
        )}
      </div>

      <DeleteForeverDialog
        open={toDelete.length > 0}
        message={
          toDelete.length === 1
            ? `“${toDelete[0].title.trim() || "Untitled"}” can’t be restored after this.`
            : `${toDelete.length} notes can’t be restored after this.`
        }
        busy={deleteForever.isPending}
        onCancel={cancelDelete}
        onConfirm={() =>
          deleteForever.mutate(
            toDelete.map((note) => note.id),
            { onSettled: cancelDelete }
          )
        }
      />
    </section>
  );
}

function BinRow({ note, onDelete }: { note: BinnedNote; onDelete: () => void }) {
  const restore = useRestoreNote();
  const title = note.title.trim() || "Untitled";

  return (
    <li className="flex items-center gap-1 py-3.5 pl-4 pr-2 md:pl-6 md:pr-4">
      <div className="min-w-0 flex-1">
        <h2 className="ui-note-title truncate text-[15px] font-medium tracking-tight text-foreground">
          {title}
        </h2>
        <p className="mt-0.5 text-[13px] text-muted">{timeLeft(note)}</p>
        <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-muted">
          {getNotePreview(note.preview, 140)}
        </p>
      </div>
      <button
        type="button"
        disabled={restore.isPending}
        aria-label={`Restore: ${title}`}
        onClick={() => restore.mutate(note.id)}
        className={REVIEW_ACTION}
      >
        Restore
      </button>
      <button
        type="button"
        aria-label={`Delete for good: ${title}`}
        onClick={onDelete}
        className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-subtle transition-colors duration-fast ease-out hover:bg-hover hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
      >
        <Trash2 className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
    </li>
  );
}
