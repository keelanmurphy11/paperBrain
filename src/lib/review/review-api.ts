import { createClient } from "@/lib/supabase/client";
import type { NoteId, SourceType, TipTapDoc } from "@/types";

export type ToReview = {
  note_id: NoteId;
  added_at: string;
  show_name: string | null;
  source_type: SourceType;
};

/** A note as it was before and after it was simplified. */
export type Simplification = {
  id: string;
  before: TipTapDoc;
  after: TipTapDoc;
};

/** Notes with AI content added since they were last reviewed, newest first. */
export async function fetchToReview(): Promise<ToReview[]> {
  const { data, error } = await createClient()
    .from("notes_to_review")
    .select("note_id, added_at, show_name, source_type")
    .order("added_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as ToReview[];
}

export async function setReviewed(noteId: NoteId, reviewed: boolean): Promise<void> {
  const supabase = createClient();
  // Delete first, so the database stamps the time and not this device's clock
  const removed = await supabase.from("note_reviews").delete().eq("note_id", noteId);
  if (removed.error) throw removed.error;
  if (!reviewed) return;
  const { error } = await supabase.from("note_reviews").insert({ note_id: noteId });
  if (error) throw error;
}

/** The last time a note was simplified, unless that was undone. */
export async function fetchSimplification(noteId: NoteId): Promise<Simplification | null> {
  const { data, error } = await createClient()
    .from("note_simplifications")
    .select("id, before, after")
    .eq("note_id", noteId)
    .is("undone_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as Simplification | null;
}

export async function recordSimplification(
  noteId: NoteId,
  before: TipTapDoc,
  after: TipTapDoc
): Promise<Simplification> {
  const { data, error } = await createClient()
    .from("note_simplifications")
    .insert({ note_id: noteId, before, after })
    .select("id, before, after")
    .single();
  if (error) throw error;
  return data as Simplification;
}

export async function recordUndo(id: string): Promise<void> {
  const { error } = await createClient()
    .from("note_simplifications")
    .update({ undone_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}
