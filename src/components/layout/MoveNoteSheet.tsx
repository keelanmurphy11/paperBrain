"use client";

import { Check, Folder as FolderIcon, FolderInput, Inbox } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { useMoveNote } from "@/hooks/use-arrange";
import { buildFolderPickerOptions, useFolders } from "@/hooks/use-folders";
import { useNotes } from "@/hooks/use-notes";
import { cn } from "@/lib/utils";
import { useNoteDragStore } from "@/store/note-drag";
import type { NoteId } from "@/types";

/**
 * On a phone the folders aren't on screen beside the notes, so while a note is
 * dragged a bar appears to drop it on, which then asks for the folder.
 */
export function MoveNoteSheet() {
  const touchDragging = useNoteDragStore((s) => s.touchDragging);
  const movingNoteId = useNoteDragStore((s) => s.movingNoteId);

  return (
    <>
      {touchDragging ? (
        <div
          data-drop-tray=""
          className="ui-drop-tray fixed inset-x-0 bottom-0 z-[65] flex items-center justify-center gap-2 border-t border-border bg-surface px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 text-sm font-medium text-accent shadow-lg md:hidden"
        >
          <FolderInput className="size-5" strokeWidth={1.75} aria-hidden />
          Drop here to move to a folder
        </div>
      ) : null}
      {movingNoteId ? <FolderSheet key={movingNoteId} noteId={movingNoteId} /> : null}
    </>
  );
}

function FolderSheet({ noteId }: { noteId: NoteId }) {
  const { data: folders = [] } = useFolders();
  const { data: notes = [] } = useNotes();
  const moveNote = useMoveNote();
  const setDrag = useNoteDragStore((s) => s.set);
  const options = useMemo(() => buildFolderPickerOptions(folders), [folders]);
  const note = notes.find((n) => n.id === noteId);
  const close = () => setDrag({ movingNoteId: null });
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
    // Not on Cancel, which would show a focus ring after a touch
    dialog.current?.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      aria-label="Move to folder"
      onClose={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="ui-move-sheet mx-auto mb-0 mt-auto max-h-[75dvh] w-full max-w-md overflow-hidden rounded-t-2xl border border-border bg-surface p-0 text-foreground shadow-lg outline-none md:mb-auto md:rounded-2xl"
    >
      <div className="flex max-h-[75dvh] flex-col">
        <div className="flex items-center gap-3 border-b border-border-subtle px-4 py-3">
          <p className="min-w-0 flex-1 truncate text-sm font-medium">
            Move “{note?.title.trim() || "Untitled"}” to
          </p>
          <button
            type="button"
            onClick={close}
            className="min-h-11 rounded-md px-2 text-sm text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
          >
            Cancel
          </button>
        </div>
        <ul className="min-h-0 overflow-y-auto overscroll-contain py-1 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {options.map((option) => {
            const current = option.id === note?.folder_id;
            const Icon = option.isInbox ? Inbox : FolderIcon;
            return (
              <li key={option.id}>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    if (!current) void moveNote(noteId, option.id);
                  }}
                  style={{ paddingLeft: 16 + option.depth * 20 }}
                  className={cn(
                    "flex min-h-12 w-full items-center gap-3 pr-4 text-left text-base transition-colors duration-fast ease-out hover:bg-hover focus-visible:bg-hover focus-visible:outline-none",
                    current && "text-accent"
                  )}
                >
                  <Icon className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{option.name}</span>
                  {current ? <Check className="size-4 shrink-0" aria-hidden /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
