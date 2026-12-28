"use client";

import { NoteListItem } from "@/components/layout/NoteListItem";
import { SwipeToDelete } from "@/components/layout/SwipeToDelete";
import { useDragList } from "@/hooks/use-drag-list";
import { useMoveNote } from "@/hooks/use-arrange";
import { useNoteDragStore } from "@/store/note-drag";
import { useMoveNoteToBin } from "@/hooks/use-bin";
import type { NoteSummary } from "@/types";
import { cn } from "@/lib/utils";

type NoteListProps = {
  notes: NoteSummary[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  getMeta?: (note: NoteSummary) => string | null | undefined;
  onMetaClick?: (note: NoteSummary) => void;
  /** Called when a note is dragged to a new place in the list. Must render at once. */
  onArrange: (id: string, index: number) => void;
  className?: string;
};

/** Apple Notes–style list: generous rows, hairline dividers, optional thumbnails. */
export function NoteList({
  notes,
  selectedId,
  onSelect,
  getMeta,
  onMetaClick,
  onArrange,
  className,
}: NoteListProps) {
  const moveToBin = useMoveNoteToBin();
  const moveNote = useMoveNote();
  const setDrag = useNoteDragStore((s) => s.set);
  const listRef = useDragList({
    layout: "list",
    dropsOnFolders: true,
    // A row swiped open shows its Delete button and stays put
    canStart: (row) => !row.querySelector('.ui-swipe-delete[aria-hidden="false"]'),
    canDropOn: (id, target) =>
      target.dataset.dropTray !== undefined ||
      target.dataset.dropFolder !== notes.find((n) => n.id === id)?.folder_id,
    onStart: (_id, touch) => setDrag({ touchDragging: touch }),
    onEnd: () => setDrag({ touchDragging: false }),
    onReorder: (id, drop) => {
      if ("index" in drop) onArrange(id, drop.index);
    },
    onDropOn: (id, target) => {
      if (target.dataset.dropFolder) void moveNote(id, target.dataset.dropFolder);
      else setDrag({ movingNoteId: id });
    },
  });

  if (notes.length === 0) return null;

  return (
    <ul ref={listRef} className={cn("ui-note-list relative flex flex-col", className)}>
      {notes.map((note, index) => (
        <li
          key={note.id}
          data-sort-id={note.id}
          // Skip layout and paint for rows that are off screen
          className="ui-note-item [contain-intrinsic-size:auto_88px] [content-visibility:auto]"
        >
          {/* The first one is only there so that rows don't change height when moved */}
          <div
            className={cn(
              "ui-note-divider ml-[1rem] border-t border-border-subtle md:ml-5",
              index === 0 && "opacity-0"
            )}
            aria-hidden
          />
          <SwipeToDelete
            label={`Delete ${note.title.trim() || "Untitled"}`}
            onDelete={() => moveToBin.mutate(note.id)}
          >
            <NoteListItem
              note={note}
              selected={note.id === selectedId}
              onSelect={onSelect}
              meta={getMeta?.(note)}
              onMetaClick={
                onMetaClick ? () => onMetaClick(note) : undefined
              }
            />
          </SwipeToDelete>
        </li>
      ))}
    </ul>
  );
}
