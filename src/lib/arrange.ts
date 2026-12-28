import type { Folder, FolderId, NoteSummary } from "@/types";

/** Notes in the order they were dragged into. Notes not placed yet come first. */
export function applyNoteOrder(notes: NoteSummary[], order: string[]): NoteSummary[] {
  const place = new Map(order.map((id, index) => [id, index]));
  return [...notes].sort((a, b) => {
    const byPlace = (place.get(a.id) ?? -1) - (place.get(b.id) ?? -1);
    return (
      byPlace ||
      new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    );
  });
}

/**
 * Move one id to `index` among the visible ids. `all` can hold more ids than
 * are visible (a tag filter hides some); those keep their place.
 */
export function moveInOrder(
  all: string[],
  visible: string[],
  id: string,
  index: number
): string[] {
  const others = visible.filter((other) => other !== id);
  const next = all.filter((other) => other !== id);
  const before = others[index - 1];
  const after = others[index];
  const at = before
    ? next.indexOf(before) + 1
    : after
      ? next.indexOf(after)
      : 0;
  next.splice(at, 0, id);
  return next;
}

export type FolderRow = { folder: Folder; depth: 0 | 1; hasChildren: boolean };

/** Where a dragged folder was let go, among the rows left in the list. */
export type FolderDrop = { into: FolderId } | { index: number; depth: 0 | 1 };

export type FolderArrangement = { parentId: FolderId | null; folderIds: FolderId[] };

/**
 * The new parent and the new order of everything in it. `rows` are the folders
 * on screen without the dragged one. `siblings` lists all folders in a parent,
 * in order.
 */
export function placeFolder(
  rows: FolderRow[],
  siblings: (parentId: FolderId | null) => Folder[],
  id: FolderId,
  drop: FolderDrop
): FolderArrangement {
  const idsIn = (parentId: FolderId | null) =>
    siblings(parentId)
      .filter((f) => !f.is_inbox && f.id !== id)
      .map((f) => f.id);

  if ("into" in drop) {
    return { parentId: drop.into, folderIds: [...idsIn(drop.into), id] };
  }

  const above = rows.slice(0, drop.index).reverse();
  const root = above.find((row) => row.depth === 0)?.folder.id ?? null;
  const parentId = drop.depth === 1 ? root : null;
  const childAbove = above[0]?.depth === 1 ? above[0].folder.id : null;
  const previous = drop.depth === 1 ? childAbove : root;
  const folderIds = idsIn(parentId);
  folderIds.splice(previous ? folderIds.indexOf(previous) + 1 : 0, 0, id);
  return { parentId, folderIds };
}

/** The folders as they will be once the arrangement is saved. */
export function arrangeFolders(
  folders: Folder[],
  { parentId, folderIds }: FolderArrangement
): Folder[] {
  return folders.map((folder) => {
    const index = folderIds.indexOf(folder.id);
    return index < 0 ? folder : { ...folder, parent_id: parentId, position: index + 1 };
  });
}
