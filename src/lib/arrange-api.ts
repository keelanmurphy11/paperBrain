import { createClient } from "@/lib/supabase/client";
import type { FolderArrangement } from "@/lib/arrange";

/** Note ids in the order they were dragged into, by folder id or "all". */
export type NoteOrders = Record<string, string[]>;

export async function fetchNoteOrders(): Promise<NoteOrders> {
  const { data, error } = await createClient()
    .from("note_orders")
    .select("list, note_ids");
  if (error) throw error;
  return Object.fromEntries(
    (data ?? []).map((row) => [row.list as string, row.note_ids as string[]])
  );
}

export async function saveNoteOrder(list: string, noteIds: string[]): Promise<void> {
  const { error } = await createClient()
    .from("note_orders")
    .upsert({ list, note_ids: noteIds }, { onConflict: "user_id,list" });
  if (error) throw error;
}

export async function saveFolderArrangement({
  parentId,
  folderIds,
}: FolderArrangement): Promise<void> {
  const { error } = await createClient().rpc("arrange_folders", {
    parent: parentId,
    folder_ids: folderIds,
  });
  if (error) throw error;
}
