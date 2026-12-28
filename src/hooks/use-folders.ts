"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createFolder,
  deleteFolder,
  ensureInboxFolder,
  fetchFolders,
  moveNoteToFolder,
  renameFolder,
  type CreateFolderOptions,
  type DeleteFolderMode,
} from "@/lib/folders-api";
import { refreshAfterBinChange } from "@/hooks/use-bin";
import { cacheNote, noteQueryKey, notesQueryKey } from "@/hooks/use-notes";
import type { Folder, FolderId, Note, NoteSummary } from "@/types";

export const foldersQueryKey = ["folders"] as const;

export function useFolders() {
  return useQuery({
    queryKey: foldersQueryKey,
    queryFn: async () => {
      await ensureInboxFolder();
      return fetchFolders();
    },
  });
}

export function useCreateFolder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (options: CreateFolderOptions) => createFolder(options),
    onSuccess: (folder) => {
      queryClient.setQueryData<Folder[]>(foldersQueryKey, (prev) => {
        if (!prev) return [folder];
        if (prev.some((f) => f.id === folder.id)) return prev;
        return sortFolders([...prev, folder]);
      });
    },
  });
}

export function useRenameFolder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, name }: { id: FolderId; name: string }) =>
      renameFolder(id, name),
    onSuccess: (folder) => {
      queryClient.setQueryData<Folder[]>(foldersQueryKey, (prev) => {
        if (!prev) return [folder];
        return sortFolders(prev.map((f) => (f.id === folder.id ? folder : f)));
      });
    },
  });
}

export function useDeleteFolder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      id,
      mode,
    }: {
      id: FolderId;
      mode: DeleteFolderMode;
    }) => deleteFolder(id, mode),
    onSuccess: async () => {
      refreshAfterBinChange(queryClient);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: foldersQueryKey }),
        queryClient.invalidateQueries({ queryKey: notesQueryKey }),
        queryClient.invalidateQueries({ queryKey: ["note"] }),
      ]);
    },
  });
}

export function useMoveNoteToFolder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      noteId,
      folderId,
    }: {
      noteId: string;
      folderId: FolderId;
    }) => moveNoteToFolder(noteId, folderId),
    onMutate: async ({ noteId, folderId }) => {
      await queryClient.cancelQueries({ queryKey: notesQueryKey });
      const previous = queryClient.getQueryData<NoteSummary[]>(notesQueryKey);
      const previousNote = queryClient.getQueryData<Note>(noteQueryKey(noteId));

      queryClient.setQueryData<NoteSummary[]>(notesQueryKey, (prev) =>
        prev?.map((n) => (n.id === noteId ? { ...n, folder_id: folderId } : n))
      );
      queryClient.setQueryData<Note | null>(noteQueryKey(noteId), (prev) =>
        prev ? { ...prev, folder_id: folderId } : prev
      );

      return { previous, previousNote };
    },
    onError: (_err, { noteId }, context) => {
      if (context?.previous) {
        queryClient.setQueryData(notesQueryKey, context.previous);
      }
      if (context?.previousNote) {
        queryClient.setQueryData(noteQueryKey(noteId), context.previousNote);
      }
    },
    onSuccess: (note) => cacheNote(queryClient, note),
  });
}

export function sortFolders(folders: Folder[]): Folder[] {
  return [...folders].sort((a, b) => {
    if (a.is_inbox !== b.is_inbox) return a.is_inbox ? -1 : 1;
    if (a.position !== b.position) return a.position - b.position;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
}

export function getRootFolders(folders: Folder[]): Folder[] {
  return sortFolders(folders.filter((f) => f.parent_id === null));
}

export function getChildFolders(
  folders: Folder[],
  parentId: FolderId
): Folder[] {
  return sortFolders(folders.filter((f) => f.parent_id === parentId));
}

/** Direct notes in a folder (does not include subfolder notes). */
export function notesInFolder(notes: NoteSummary[], folderId: FolderId): NoteSummary[] {
  return notes.filter((n) => n.folder_id === folderId);
}

/** Direct note count only — keeps parent vs subfolder counts predictable. */
export function folderNoteCount(notes: NoteSummary[], folderId: FolderId): number {
  return notes.filter((n) => n.folder_id === folderId).length;
}

/** Notes in a folder and its subfolders, which are all affected by deleting it. */
export function folderTreeNoteCount(
  notes: NoteSummary[],
  folders: Folder[],
  folderId: FolderId
): number {
  return getChildFolders(folders, folderId).reduce(
    (sum, child) => sum + folderNoteCount(notes, child.id),
    folderNoteCount(notes, folderId)
  );
}

/** Notes sitting in Inbox (the default landing place for unsorted work). */
export function inboxUnfiledCount(notes: NoteSummary[], folders: Folder[]): number {
  const inbox = folders.find((f) => f.is_inbox);
  if (!inbox) return 0;
  return folderNoteCount(notes, inbox.id);
}

export function getFolderPath(
  folders: Folder[],
  folderId: FolderId | null | undefined
): string {
  if (!folderId) return "Unfiled";
  const folder = folders.find((f) => f.id === folderId);
  if (!folder) return "Unfiled";
  if (!folder.parent_id) return folder.name;
  const parent = folders.find((f) => f.id === folder.parent_id);
  return parent ? `${parent.name} / ${folder.name}` : folder.name;
}

export type FolderPickerOption = {
  id: FolderId;
  name: string;
  path: string;
  isInbox: boolean;
  depth: 0 | 1;
};

/** Flat list of folders for pickers/search filters (Inbox first, then roots + children). */
export function buildFolderPickerOptions(
  folders: Folder[]
): FolderPickerOption[] {
  const options: FolderPickerOption[] = [];
  for (const root of getRootFolders(folders)) {
    options.push({
      id: root.id,
      name: root.name,
      path: root.name,
      isInbox: root.is_inbox,
      depth: 0,
    });
    for (const child of getChildFolders(folders, root.id)) {
      options.push({
        id: child.id,
        name: child.name,
        path: `${root.name} / ${child.name}`,
        isInbox: false,
        depth: 1,
      });
    }
  }
  return options;
}
