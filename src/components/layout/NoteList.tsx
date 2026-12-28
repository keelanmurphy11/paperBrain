"use client";

import { NoteListItem } from "@/components/layout/NoteListItem";
import type { NoteSummary } from "@/types";
import { cn } from "@/lib/utils";

type NoteListProps = {
  notes: NoteSummary[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  getMeta?: (note: NoteSummary) => string | null | undefined;
  onMetaClick?: (note: NoteSummary) => void;
  className?: string;
};

/** Apple Notes–style list: generous rows, hairline dividers, optional thumbnails. */
export function NoteList({
  notes,
  selectedId,
  onSelect,
  getMeta,
  onMetaClick,
  className,
}: NoteListProps) {
  if (notes.length === 0) return null;

  return (
    <ul className={cn("ui-note-list flex flex-col", className)}>
      {notes.map((note, index) => (
        <li
          key={note.id}
          // Skip layout and paint for rows that are off screen
          className="ui-note-item [contain-intrinsic-size:auto_88px] [content-visibility:auto]"
        >
          {index > 0 ? (
            <div
              className="ui-note-divider ml-[1rem] border-t border-border-subtle md:ml-5"
              aria-hidden
            />
          ) : null}
          <NoteListItem
            note={note}
            selected={note.id === selectedId}
            onSelect={onSelect}
            meta={getMeta?.(note)}
            onMetaClick={
              onMetaClick ? () => onMetaClick(note) : undefined
            }
          />
        </li>
      ))}
    </ul>
  );
}
