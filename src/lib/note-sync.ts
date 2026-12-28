import { createStore, del, set, values } from "idb-keyval";
import { restoreFromBin } from "@/lib/bin-api";
import { formatNoteDate } from "@/lib/format";
import { syncOutgoingLinks } from "@/lib/links-api";
import { NoteSaver, type DraftStore, type SaverBackend } from "@/lib/note-saver";
import { withNewSourceIds } from "@/lib/notes";
import { createNote, fetchNote, updateNote } from "@/lib/notes-api";
import { copySources, syncSources } from "@/lib/sources-api";
import { createClient } from "@/lib/supabase/client";
import type { Note } from "@/types";

function errorCode(error: unknown): string {
  return String((error as { code?: unknown } | null)?.code ?? "");
}

/** Refused by a database rule, so trying again won't help. */
function isRefused(error: unknown): boolean {
  return /^(22|23|42)/.test(errorCode(error));
}

async function ignoreRefusal<T>(what: string, work: Promise<T>) {
  try {
    return await work;
  } catch (error) {
    if (!isRefused(error)) throw error;
    console.warn(`Couldn’t save ${what}`, error);
  }
}

export function otherVersionTitle(note: Note): string {
  const title = note.title.trim() || "Untitled";
  return `${title} (other device, ${formatNoteDate(note.updated_at)})`;
}

/** `onDetailsChanged` hears which notes had sources or links updated. */
export function createBackend(
  onDetailsChanged: (change: { sourcesOf?: string; linkedNotes?: string[] }) => void
): SaverBackend {
  // Notes whose saved sources are known to match these ids
  const syncedSources = new Map<string, string>();

  return {
    update: (draft) =>
      updateNote(draft.noteId, draft.base.updated_at, {
        title: draft.title,
        content: draft.content,
        content_text: draft.contentText,
      }),

    fetch: fetchNote,
    restore: restoreFromBin,

    async recreate(draft) {
      const { data, error } = await createClient().auth.getUser();
      if (error) throw error;
      // Signed out, or someone else's edits: nothing was deleted, so wait
      if (data.user.id !== draft.base.user_id) {
        throw new Error("Signed in to a different account");
      }
      const note = {
        id: draft.noteId,
        title: draft.title,
        content: draft.content,
        content_text: draft.contentText,
      };
      syncedSources.delete(draft.noteId);
      try {
        return await createNote({ ...note, folderId: draft.base.folder_id });
      } catch (err) {
        // The folder may be gone too; the Inbox always exists
        if (errorCode(err) !== "23503") throw err;
        return createNote(note);
      }
    },

    async createCopy(id, note) {
      const title = otherVersionTitle(note);
      const { content, newIds } = withNewSourceIds(note.content);
      try {
        await createNote({
          id,
          title,
          folderId: note.folder_id,
          content,
          content_text: note.content_text,
        });
      } catch (error) {
        // Already made by an earlier try
        if (errorCode(error) === "23505") return { title };
        throw error;
      }
      // The copy already shows its sources, so this must not stop the save
      await copySources(note.id, id, note.content, newIds).catch((error) =>
        console.warn("Couldn’t copy sources", error)
      );
      return { title };
    },

    async syncDetails(draft) {
      const { noteId } = draft;
      const links = await ignoreRefusal(
        "links",
        syncOutgoingLinks(noteId, draft.linkIds)
      );
      const linkedNotes = links ? links.added.concat(links.removed) : [];
      if (linkedNotes.length > 0) onDetailsChanged({ linkedNotes });

      const inNote = new Set(
        JSON.stringify(draft.content).match(/"sourceId":"[^"]+"/g)
      );
      const key = Array.from(inNote).sort().join();
      if (syncedSources.get(noteId) === key) return;
      const changed = await ignoreRefusal(
        "sources",
        syncSources(noteId, draft.content, draft.sources)
      );
      syncedSources.set(noteId, key);
      if (changed) onDetailsChanged({ sourcesOf: noteId });
    },
  };
}

function createDraftStore(): DraftStore {
  if (typeof indexedDB === "undefined") {
    // Rendering on the server, where there are no edits
    return { load: async () => [], save: async () => {}, remove: async () => {} };
  }
  const store = createStore("paperbrain-drafts", "drafts");
  return {
    load: () => values(store),
    save: (draft) => set(draft.noteId, draft, store),
    remove: (noteId) => del(noteId, store),
  };
}

type DetailsListener = Parameters<typeof createBackend>[0];
const detailsListeners = new Set<DetailsListener>();

export function onDetailsChanged(listener: DetailsListener) {
  detailsListeners.add(listener);
  return () => void detailsListeners.delete(listener);
}

let saver: NoteSaver | null = null;

/** The one saver for this browser tab. */
export function getNoteSaver(): NoteSaver {
  saver ??= new NoteSaver(
    createBackend((change) => {
      for (const listener of detailsListeners) listener(change);
    }),
    createDraftStore()
  );
  return saver;
}

/** A full note, including edits that are still on their way to the database. */
export async function fetchNoteWithEdits(id: string): Promise<Note | null> {
  const draft = getNoteSaver().pending(id);
  if (!draft) return fetchNote(id);
  return {
    ...draft.base,
    title: draft.title,
    content: draft.content,
    content_text: draft.contentText,
  };
}
