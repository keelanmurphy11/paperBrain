"use client";

import { Folder as FolderIcon } from "lucide-react";
import { useReducer } from "react";
import { flushSync } from "react-dom";
import { useArrangeFolders } from "@/hooks/use-arrange";
import { useDragList } from "@/hooks/use-drag-list";
import { folderNoteCount, getChildFolders, useFolders } from "@/hooks/use-folders";
import { moveInOrder } from "@/lib/arrange";
import type { FolderId, NoteSummary } from "@/types";
import { cn } from "@/lib/utils";

type SubfolderSectionProps = {
  parentId: FolderId | null;
  notes: NoteSummary[];
  onSelect: (folderId: string) => void;
  className?: string;
};

export function SubfolderSection({
  parentId,
  notes,
  onSelect,
  className,
}: SubfolderSectionProps) {
  const { data: folders = [] } = useFolders();
  const subfolders = parentId ? getChildFolders(folders, parentId) : [];
  const arrangeFolders = useArrangeFolders();
  const [, renderNow] = useReducer((n: number) => n + 1, 0);
  const listRef = useDragList({
    layout: "wrap",
    onReorder: (id, drop) => {
      if (!("index" in drop)) return;
      const ids = subfolders.map((f) => f.id);
      flushSync(() => {
        arrangeFolders({ parentId, folderIds: moveInOrder(ids, ids, id, drop.index) });
        renderNow();
      });
    },
  });

  if (subfolders.length === 0) return null;

  return (
    <section className={cn("px-4 pb-2 pt-1 md:px-6", className)}>
      <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-subtle">
        Folders
      </p>
      <ul ref={listRef} className="relative flex flex-wrap gap-2">
        {subfolders.map((folder) => {
          const count = folderNoteCount(notes, folder.id);
          return (
            <li key={folder.id} data-sort-id={folder.id}>
              <button
                type="button"
                data-drop-folder={folder.id}
                onClick={() => onSelect(folder.id)}
                className={cn(
                  "inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-background px-3 py-2 text-left transition-colors duration-fast ease-out",
                  "hover:border-border hover:bg-hover",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
                )}
              >
                <FolderIcon
                  className="size-3.5 shrink-0 text-accent"
                  strokeWidth={1.75}
                  aria-hidden
                />
                <span className="max-w-[10rem] truncate text-sm text-foreground">
                  {folder.name}
                </span>
                <span className="text-[11px] tabular-nums text-muted-subtle">
                  {count}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
