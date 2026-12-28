import { createClient } from "@/lib/supabase/client";
import type { FolderId, Note, NoteId } from "@/types";

/** How long the database keeps a note in the bin (see the note_bin migration). */
export const BIN_DAYS = 30;

export type BinnedNote = {
  id: NoteId;
  title: string;
  preview: string;
  deleted_at: string;
};

export async function moveToBin(target: {
  noteIds?: NoteId[];
  /** Every note directly in these folders. */
  folderIds?: FolderId[];
}): Promise<void> {
  const { error } = await createClient().rpc("move_to_bin", {
    note_ids: target.noteIds ?? [],
    folder_ids: target.folderIds ?? [],
  });
  if (error) throw error;
}

export async function fetchBin(): Promise<BinnedNote[]> {
  const { data, error } = await createClient().rpc("binned_notes");
  if (error) throw error;
  return (data ?? []) as BinnedNote[];
}

/** Put a note back. Null when it isn't in the bin. */
export async function restoreFromBin(noteId: NoteId): Promise<Note | null> {
  const { data, error } = await createClient()
    .rpc("restore_from_bin", { note_id: noteId })
    .maybeSingle();
  if (error) throw error;
  return data as Note | null;
}

/** Delete for good. Leaves notes alone that aren't in the bin. */
export async function deleteFromBin(noteIds: NoteId[]): Promise<void> {
  const { error } = await createClient().rpc("delete_from_bin", {
    note_ids: noteIds,
  });
  if (error) throw error;
}

/** Delete for good what has been in the bin for longer than BIN_DAYS. */
export async function clearOldBin(): Promise<void> {
  const { error } = await createClient().rpc("clear_old_bin");
  if (error) throw error;
}
