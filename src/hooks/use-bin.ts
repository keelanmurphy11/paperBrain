"use client";

import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { cacheNote, noteQueryKey, notesQueryKey } from "@/hooks/use-notes";
import { deleteFromBin, fetchBin, moveToBin, restoreFromBin } from "@/lib/bin-api";
import { getNoteSaver } from "@/lib/note-sync";
import { toast } from "@/store/toast";
import type { Note, NoteId, NoteSummary } from "@/types";

export const binQueryKey = ["bin"] as const;
const moveToBinKey = ["move-to-bin"] as const;

/** Only the newest message about the bin is worth showing. */
const BIN_TOAST = "bin";

/** The request never got an answer. Supabase passes that on as text. */
function isConnectionError(error: Error): boolean {
  return /^(TypeError|AbortError)|failed to fetch|load failed/i.test(error.message);
}

export function useBin() {
  return useQuery({ queryKey: binQueryKey, queryFn: fetchBin });
}

/** Notes on their way to the bin, also while waiting for a connection. */
export function useNotesBeingBinned(): NoteId[] {
  return useMutationState({
    filters: { mutationKey: moveToBinKey, status: "pending" },
    select: (mutation) => mutation.state.variables as NoteId,
  });
}

/** Everything besides the note list that shows or leaves out binned notes. */
export function refreshAfterBinChange(queryClient: QueryClient) {
  for (const queryKey of [binQueryKey, ["to-review"], ["search"], ["backlinks"], ["podcast-jobs"]]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

/**
 * Put a note in the bin. It leaves the lists at once and comes back if that
 * fails. Without a connection it is sent once there is one.
 */
export function useMoveNoteToBin() {
  const queryClient = useQueryClient();
  const restore = useRestoreNote();

  return useMutation({
    mutationKey: moveToBinKey,
    mutationFn: async (id: NoteId) => {
      const saver = getNoteSaver();
      // The bin should hold the latest edits too
      await saver.flush(id);
      await saver.whileDeleting(id, () => moveToBin({ noteIds: [id] }));
    },
    // Try even when the device says it is offline: it is often wrong about that
    networkMode: "offlineFirst",
    retry: (failures, error) => {
      if (!isConnectionError(error)) return false;
      if (failures === 0) {
        toast("No connection. The note goes to the bin once you’re back online.", "info", {
          key: BIN_TOAST,
        });
      }
      return true;
    },
    retryDelay: (failures) => Math.min(1000 * 2 ** failures, 10_000),
    onSuccess: async (_data, id) => {
      // An answer already on its way could still have the note
      await Promise.all([
        queryClient.cancelQueries({ queryKey: notesQueryKey }),
        queryClient.cancelQueries({ queryKey: noteQueryKey(id) }),
      ]);
      queryClient.setQueryData<Note | null>(noteQueryKey(id), null);
      queryClient.setQueryData<NoteSummary[]>(notesQueryKey, (prev) =>
        prev?.filter((note) => note.id !== id)
      );
      refreshAfterBinChange(queryClient);
      toast("Moved to the bin", "info", {
        key: BIN_TOAST,
        action: { label: "Undo", run: () => restore.mutate(id) },
      });
    },
    onError: (error) => {
      console.error("Failed to move note to the bin", error);
      toast("Couldn’t delete the note. Try again.", "error", { key: BIN_TOAST });
    },
  });
}

export function useRestoreNote() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: restoreFromBin,
    onSuccess: (note) => {
      if (note) cacheNote(queryClient, note);
      // Restored or deleted for good on another device
      else void queryClient.invalidateQueries({ queryKey: notesQueryKey });
      refreshAfterBinChange(queryClient);
      toast(note ? "Note restored" : "That note is no longer in the bin", "info", {
        key: BIN_TOAST,
      });
    },
    onError: (error) => {
      console.error("Failed to restore note", error);
      toast("Couldn’t restore the note. Try again.", "error", { key: BIN_TOAST });
    },
  });
}

export function useDeleteForever() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteFromBin,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: binQueryKey }),
    onError: (error) => {
      console.error("Failed to delete from the bin", error);
      toast("Couldn’t delete. Check your connection and try again.", "error", {
        key: BIN_TOAST,
      });
    },
  });
}
