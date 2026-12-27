import { createClient } from "@/lib/supabase/client";
import { ensureInboxFolder } from "@/lib/folders-api";
import { EMPTY_DOC } from "@/lib/notes";
import type { FolderId, Note, NoteSummary, TipTapDoc } from "@/types";

/** Below Supabase's limit of 1,000 rows per request. */
const LIST_PAGE_SIZE = 500;
const FULL_PAGE_SIZE = 100;

/** Fetch every page, walking up the ids so edits in between can't hide a note. */
async function fetchAllPages<T extends { id: string }>(
  columns: string,
  pageSize: number
): Promise<T[]> {
  const supabase = createClient();
  const rows: T[] = [];
  for (;;) {
    let query = supabase
      .from("notes")
      .select(columns)
      .order("id", { ascending: true })
      .limit(pageSize);
    const last = rows.at(-1);
    if (last) query = query.gt("id", last.id);

    const { data, error } = await query;
    if (error) throw error;
    const page = (data ?? []) as unknown as T[];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

function newestFirst<T extends { updated_at: string }>(rows: T[]): T[] {
  return rows.sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );
}

/** Every note, without its content. */
export async function fetchNoteList(): Promise<NoteSummary[]> {
  return newestFirst(
    await fetchAllPages<NoteSummary>(
      "id, title, created_at, updated_at, user_id, folder_id, preview:note_preview, thumbnail:note_thumbnail",
      LIST_PAGE_SIZE
    )
  );
}

/** Every note in full. Only for exports: use fetchNoteList for lists. */
export async function fetchNotes(): Promise<Note[]> {
  return newestFirst(await fetchAllPages<Note>("*", FULL_PAGE_SIZE));
}

export async function fetchNotesByIds(ids: string[]): Promise<Note[]> {
  if (ids.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase.from("notes").select("*").in("id", ids);
  if (error) throw error;
  return (data ?? []) as Note[];
}

export async function fetchNote(id: string): Promise<Note | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("notes")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) throw error;
  return data as Note | null;
}

export type CreateNoteOptions = {
  /** Chosen by the database when omitted. */
  id?: string;
  title?: string;
  /** Defaults to the user's Inbox when omitted. */
  folderId?: FolderId | null;
  content?: TipTapDoc;
  content_text?: string;
};

export async function createNote(
  options: CreateNoteOptions = {}
): Promise<Note> {
  const supabase = createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError) throw userError;
  if (!user) throw new Error("Not authenticated");

  let folderId = options.folderId ?? null;
  if (!folderId) {
    const inbox = await ensureInboxFolder();
    folderId = inbox.id;
  }

  const { data, error } = await supabase
    .from("notes")
    .insert({
      ...(options.id ? { id: options.id } : {}),
      title: options.title?.trim() ?? "",
      content: options.content ?? EMPTY_DOC,
      content_text: options.content_text ?? "",
      user_id: user.id,
      folder_id: folderId,
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as Note;
}

export type UpdateNotePayload = {
  title: string;
  content: TipTapDoc;
  content_text: string;
};

/**
 * Save a note, but only over the version it was edited from. Returns null when
 * the note has changed or gone since `expectedUpdatedAt`.
 */
export async function updateNote(
  id: string,
  expectedUpdatedAt: string,
  payload: UpdateNotePayload
): Promise<Note | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("notes")
    .update({
      title: payload.title,
      content: payload.content,
      content_text: payload.content_text,
    })
    .eq("id", id)
    .eq("updated_at", expectedUpdatedAt)
    .select("*")
    .maybeSingle();

  if (error) throw error;
  return data as Note | null;
}

export async function deleteNote(id: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("notes").delete().eq("id", id);
  if (error) throw error;
}
