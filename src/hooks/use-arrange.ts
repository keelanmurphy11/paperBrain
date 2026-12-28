"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { foldersQueryKey, useMoveNoteToFolder } from "@/hooks/use-folders";
import { notesQueryKey } from "@/hooks/use-notes";
import { arrangeFolders, type FolderArrangement } from "@/lib/arrange";
import {
  fetchNoteOrders,
  saveFolderArrangement,
  saveNoteOrder,
  type NoteOrders,
} from "@/lib/arrange-api";
import { toast } from "@/store/toast";
import type { Folder, FolderId, NoteSummary } from "@/types";

const noteOrdersQueryKey = ["note-orders"] as const;

export function useNoteOrders() {
  return useQuery({ queryKey: noteOrdersQueryKey, queryFn: fetchNoteOrders });
}

/** Shows a new order of notes at once, then saves it. */
export function useArrangeNotes() {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    // One at a time, so quick drags are saved in the order they were made
    scope: { id: "note-order" },
    mutationFn: ({ list, noteIds }: { list: string; noteIds: string[] }) =>
      saveNoteOrder(list, noteIds),
    onError: (error) => {
      console.error("Failed to save the order", error);
      toast("Couldn’t save the new order", "error");
      void queryClient.invalidateQueries({ queryKey: noteOrdersQueryKey });
    },
  });

  return useCallback(
    (list: string, noteIds: string[]) => {
      void queryClient.cancelQueries({ queryKey: noteOrdersQueryKey });
      queryClient.setQueryData<NoteOrders>(noteOrdersQueryKey, (prev) => ({
        ...prev,
        [list]: noteIds,
      }));
      mutate({ list, noteIds });
    },
    [mutate, queryClient]
  );
}

/** Shows folders in their new place at once, then saves it. */
export function useArrangeFolders() {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    scope: { id: "folder-order" },
    mutationFn: saveFolderArrangement,
    onError: (error: { code?: string }) => {
      console.error("Failed to move folder", error);
      toast(
        error.code === "23505"
          ? "There’s already a folder with that name there"
          : "Couldn’t move folder",
        "error"
      );
      void queryClient.invalidateQueries({ queryKey: foldersQueryKey });
    },
  });

  return useCallback(
    (arrangement: FolderArrangement) => {
      void queryClient.cancelQueries({ queryKey: foldersQueryKey });
      queryClient.setQueryData<Folder[]>(
        foldersQueryKey,
        (prev) => prev && arrangeFolders(prev, arrangement)
      );
      mutate(arrangement);
    },
    [mutate, queryClient]
  );
}

/** Move a note to a folder and say so, with a way back. */
export function useMoveNote() {
  const queryClient = useQueryClient();
  const { mutateAsync } = useMoveNoteToFolder();

  return useCallback(
    async (noteId: string, folderId: FolderId) => {
      const from = queryClient
        .getQueryData<NoteSummary[]>(notesQueryKey)
        ?.find((n) => n.id === noteId)?.folder_id;
      const name = queryClient
        .getQueryData<Folder[]>(foldersQueryKey)
        ?.find((f) => f.id === folderId)?.name;
      const move = async (to: FolderId) => {
        try {
          await mutateAsync({ noteId, folderId: to });
          return true;
        } catch (error) {
          console.error("Failed to move note", error);
          toast(error instanceof Error ? error.message : "Couldn’t move note", "error");
          return false;
        }
      };
      if (!(await move(folderId))) return;
      toast(name ? `Moved to ${name}` : "Moved", "success", {
        key: "move",
        action: from ? { label: "Undo", run: () => void move(from) } : undefined,
      });
    },
    [mutateAsync, queryClient]
  );
}
