"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { getNoteSaver, onDetailsChanged } from "@/lib/note-sync";
import { toNoteSummary } from "@/lib/notes";
import {
  createNote,
  deleteNote,
  fetchNote,
  fetchNoteList,
  fetchNotesByIds,
  type CreateNoteOptions,
} from "@/lib/notes-api";
import { parseNoteIdFromPath } from "@/lib/navigation";
import { toast } from "@/store/toast";
import type { Note, NoteSummary } from "@/types";

export const notesQueryKey = ["notes"] as const;

export function noteQueryKey(id: string) {
  return ["note", id] as const;
}

/** How often an open note checks for changes from another device. */
const OPEN_NOTE_REFRESH = 30_000;
/** Recent notes kept ready, so they open at once and without signal. */
const RECENT_NOTES = 20;

/** Every note, without its content. Use useNote for one note in full. */
export function useNotes() {
  return useQuery({
    queryKey: notesQueryKey,
    queryFn: fetchNoteList,
  });
}

export function useNote(id: string) {
  return useQuery({
    queryKey: noteQueryKey(id),
    queryFn: () => fetchNote(id),
    staleTime: 10_000,
    refetchInterval: OPEN_NOTE_REFRESH,
  });
}

/** Show a note as just returned by the database, everywhere. */
export function cacheNote(queryClient: QueryClient, note: Note) {
  // An answer already on its way would be older than this
  void queryClient.cancelQueries({ queryKey: noteQueryKey(note.id) });
  queryClient.setQueryData<Note | null>(noteQueryKey(note.id), note);

  const summary = toNoteSummary(note);
  queryClient.setQueryData<NoteSummary[]>(notesQueryKey, (prev) =>
    prev
      ? [summary, ...prev.filter((n) => n.id !== note.id)].sort(
          (a, b) =>
            new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
        )
      : prev
  );
}

export function useCreateNote() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (options: CreateNoteOptions | void) =>
      createNote(options ?? {}),
    onSuccess: (note) => cacheNote(queryClient, note),
  });
}

export function useDeleteNote() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) =>
      getNoteSaver().whileDeleting(id, () => deleteNote(id)),
    onSuccess: (_data, id) => {
      void queryClient.cancelQueries({ queryKey: noteQueryKey(id) });
      queryClient.setQueryData<Note | null>(noteQueryKey(id), null);
      queryClient.setQueryData<NoteSummary[]>(notesQueryKey, (prev) =>
        prev?.filter((n) => n.id !== id)
      );
    },
  });
}

/** Whether edits left on this device by an earlier visit have been read. */
export function useDraftsReady(): boolean {
  const saver = getNoteSaver();
  return useSyncExternalStore(
    saver.subscribe,
    () => saver.isReady,
    () => false
  );
}

export function useSaveState(noteId: string) {
  const saver = getNoteSaver();
  const read = () => saver.state(noteId);
  return useSyncExternalStore(saver.subscribe, read, read);
}

/** Runs once for the whole app: sends unsaved edits and keeps lists current. */
export function useNoteSync() {
  const queryClient = useQueryClient();
  const { data: notes } = useNotes();
  const listLoaded = Boolean(notes);

  useEffect(() => {
    queryClient.setQueryDefaults(["note"], { gcTime: Infinity });
    const saver = getNoteSaver();

    const stopEvents = saver.onEvent((event) => {
      if (event.type === "saved") {
        cacheNote(queryClient, event.note);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: notesQueryKey });
      if (event.type === "recreated") {
        toast("This note was deleted on another device. Your edits brought it back.");
      } else if (parseNoteIdFromPath(window.location.pathname) !== event.noteId) {
        // The open note shows its own message
        toast("A note was changed on two devices. Both versions were kept.");
      }
    });
    const stopDetails = onDetailsChanged(({ sourcesOf, linkedNotes = [] }) => {
      if (sourcesOf) {
        void queryClient.invalidateQueries({ queryKey: ["sources", sourcesOf] });
      }
      for (const id of linkedNotes) {
        void queryClient.invalidateQueries({ queryKey: ["backlinks", id] });
      }
    });

    // Coming back online or to the app: retry now. Leaving it: save now.
    const flush = () => void saver.flushAll();
    flush();
    window.addEventListener("online", flush);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      stopEvents();
      stopDetails();
      window.removeEventListener("online", flush);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, [queryClient]);

  useEffect(() => {
    if (!listLoaded) return;
    const recent = (queryClient.getQueryData<NoteSummary[]>(notesQueryKey) ?? [])
      .slice(0, RECENT_NOTES)
      .map((note) => note.id)
      .filter((id) => !queryClient.getQueryState(noteQueryKey(id)));
    fetchNotesByIds(recent)
      .then((loaded) => {
        for (const note of loaded) {
          queryClient.setQueryData<Note | null>(noteQueryKey(note.id), (prev) =>
            prev === undefined ? note : prev
          );
        }
      })
      .catch(() => {
        // Only a head start; opening a note loads it anyway
      });
  }, [listLoaded, queryClient]);
}
