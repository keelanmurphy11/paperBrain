import type { Editor } from "@tiptap/react";
import { collectNoteLinkIdsFromContent } from "@/components/editor/extensions/note-link";
import { EMPTY_DOC, isTipTapDoc } from "@/lib/notes";
import { fetchNoteWithEdits, getNoteSaver } from "@/lib/note-sync";
import { toast } from "@/store/toast";
import type { TipTapDoc } from "@/types";

/*
 * An image whose upload finishes after its note was left. The editor it was put
 * in is gone, and the saved note never held it, so it goes to the end.
 */

const openEditors = new Map<string, Editor>();

export function registerOpenEditor(noteId: string, editor: Editor): () => void {
  openEditors.set(noteId, editor);
  return () => {
    if (openEditors.get(noteId) === editor) openEditors.delete(noteId);
  };
}

export async function addLateImage(
  noteId: string,
  attrs: { src: string; alt: string }
): Promise<void> {
  const nodes = [{ type: "image", attrs }, { type: "paragraph" }];
  const note = await fetchNoteWithEdits(noteId);
  // Deleted in the meantime
  if (!note) return;

  // It may be open again, and then only its editor may change it
  const editor = openEditors.get(noteId);
  if (editor && !editor.isDestroyed) {
    editor.commands.insertContentAt(editor.state.doc.content.size, nodes);
  } else {
    const doc = isTipTapDoc(note.content) ? note.content : EMPTY_DOC;
    const content = {
      ...doc,
      content: [...(doc.content ?? []), ...nodes],
    } as TipTapDoc;
    getNoteSaver().edit(note, {
      title: note.title,
      content,
      contentText: note.content_text,
      linkIds: Array.from(collectNoteLinkIdsFromContent(content)),
      sources: [],
    });
  }
  toast(`Image added to the end of “${note.title.trim() || "Untitled"}”`, "success");
}
