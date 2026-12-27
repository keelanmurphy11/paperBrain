import { collectNoteLinkIdsFromContent } from "@/components/editor/extensions/note-link";
import { getNoteSaver, fetchNoteWithEdits } from "@/lib/note-sync";
import { collectSourceBlocks, EMPTY_DOC, isTipTapDoc } from "@/lib/notes";
import { markAdded } from "@/lib/podcast/client";
import type { NoteResult, PodcastJob } from "@/lib/podcast/types";
import { createClient } from "@/lib/supabase/client";
import { addTagToNote } from "@/lib/tags-api";
import type { Json, TipTapDoc } from "@/types";

/*
 * Adds a finished result to the end of its note, through the same saver as
 * typing, so nothing written in the meantime is lost. Safe to repeat: the
 * source block shows whether the note already has it.
 */

/** Puts the result into an open editor. False when it can't take it yet. */
type OpenNote = (result: NoteResult) => boolean;

const open = new Map<string, OpenNote>();

/** An open note has to be changed in its editor, or the editor would undo it. */
export function registerOpenNote(noteId: string, add: OpenNote): () => void {
  open.set(noteId, add);
  return () => {
    if (open.get(noteId) === add) open.delete(noteId);
  };
}

export function hasResult(doc: unknown, result: NoteResult): boolean {
  return collectSourceBlocks(doc).some((block) => block.id === result.source.id);
}

function isBlank(doc: TipTapDoc): boolean {
  const content = (doc.content ?? []) as { type?: string; content?: unknown[] }[];
  return content.every((node) => node.type === "paragraph" && !node.content?.length);
}

/** The document with the result at the end, and where it went. */
export function withResult(doc: TipTapDoc, result: NoteResult): TipTapDoc {
  const before = isBlank(doc) ? [] : ((doc.content ?? []) as Json[]);
  return { type: "doc", content: [...before, ...result.blocks, { type: "paragraph" }] } as TipTapDoc;
}

/** True once the note is saved with the result and the job is marked. */
export async function addToNote(job: PodcastJob): Promise<boolean> {
  const { note_id: noteId, result } = job;
  if (!noteId || !result) return false;
  const saver = getNoteSaver();
  await saver.ready;

  let add = open.get(noteId);
  if (!add) {
    const note = await fetchNoteWithEdits(noteId);
    if (!note) return false;
    // It may have been opened while we were fetching it.
    add = open.get(noteId);
    if (!add) {
      const doc = isTipTapDoc(note.content) ? note.content : EMPTY_DOC;
      if (!hasResult(doc, result)) {
        const content = withResult(doc, result);
        saver.edit(note, {
          title: note.title.trim() ? note.title : result.title,
          content,
          contentText: [note.content_text.trim(), result.contentText].filter(Boolean).join("\n"),
          linkIds: Array.from(collectNoteLinkIdsFromContent(content)),
          sources: [{ ...result.source, note_id: noteId }],
        });
      }
    }
  }
  if (add && !add(result)) return false;

  await saver.flush(noteId);
  if (saver.pending(noteId)) return false;

  // The saver made the source row from the block; give it the rest.
  const { error } = await createClient()
    .from("sources")
    .upsert({ ...result.source, note_id: noteId }, { onConflict: "id" });
  if (error) throw error;
  for (const tag of result.tags) await addTagToNote(noteId, tag);
  await markAdded(job.id, result.heard);
  return true;
}
