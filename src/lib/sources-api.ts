import { createClient } from "@/lib/supabase/client";
import { collectSourceBlocks } from "@/lib/notes";
import type { Source } from "@/types";

export async function fetchSourcesForNote(noteId: string): Promise<Source[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("sources")
    .select("*")
    .eq("note_id", noteId)
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data ?? []) as Source[];
}

export type CreateSourcePayload = {
  noteId: string;
  url: string;
  title?: string | null;
};

export async function createSource(
  payload: CreateSourcePayload
): Promise<Source> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("sources")
    .insert({
      note_id: payload.noteId,
      url: payload.url,
      title: payload.title?.trim() || null,
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as Source;
}

/** A source as far as the editor knows it. Older blocks may have no saved row. */
export type KnownSource = Pick<Source, "id" | "note_id" | "url" | "title"> &
  Partial<Source>;

async function insertSources(rows: KnownSource[]): Promise<void> {
  if (rows.length === 0) return;
  const supabase = createClient();
  const { error } = await supabase.from("sources").upsert(rows, {
    onConflict: "id",
    ignoreDuplicates: true,
    // Rows can have different columns; use the database defaults for the rest
    defaultToNull: false,
  });
  if (error) throw error;
}

/**
 * Make the saved sources match the ones in the note: remove those taken out of
 * it, and put back any that returned through undo, with all their details.
 * `known` holds the sources the editor has shown. Others are left alone, because
 * another device may have just added them. Returns whether anything changed.
 */
export async function syncSources(
  noteId: string,
  content: unknown,
  known: KnownSource[]
): Promise<boolean> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("sources")
    .select("id")
    .eq("note_id", noteId);
  if (error) throw error;

  const saved = new Set((data ?? []).map((row) => row.id as string));
  const blocks = collectSourceBlocks(content);
  const inNote = new Set(blocks.map((block) => block.id));
  const knownById = new Map(known.map((source) => [source.id, source]));

  const removed = known
    .map((source) => source.id)
    .filter((id) => saved.has(id) && !inNote.has(id));
  if (removed.length > 0) {
    const { error: deleteError } = await supabase
      .from("sources")
      .delete()
      .eq("note_id", noteId)
      .in("id", removed);
    if (deleteError) throw deleteError;
  }

  const missing = blocks
    .filter((block) => !saved.has(block.id))
    .map((block) => ({ ...(knownById.get(block.id) ?? block), note_id: noteId }));
  await insertSources(missing);

  return removed.length > 0 || missing.length > 0;
}

/** Copy a note's sources to a copy of that note. */
export async function copySources(
  fromNoteId: string,
  toNoteId: string,
  content: unknown,
  newIds: Map<string, string>
): Promise<void> {
  const rows = new Map(
    (await fetchSourcesForNote(fromNoteId)).map((row) => [row.id, row])
  );
  await insertSources(
    collectSourceBlocks(content).map((block) => ({
      ...(rows.get(block.id) ?? block),
      id: newIds.get(block.id)!,
      note_id: toNoteId,
    }))
  );
}
