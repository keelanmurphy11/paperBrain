"use client";

import type { Editor, JSONContent } from "@tiptap/react";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { Fragment, Slice, type Node as DocNode } from "@tiptap/pm/model";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useCallback, useEffect, useRef } from "react";
import { EditorBubbleMenu } from "@/components/editor/EditorBubbleMenu";
import { WikiLinkMenu } from "@/components/editor/WikiLinkMenu";
import {
  insertAndUploadImages,
  NoteImage,
} from "@/components/editor/extensions/note-image";
import {
  collectSourceIdsFromDoc,
  SourceBlock,
} from "@/components/editor/extensions/source-block";
import { NoteLink } from "@/components/editor/extensions/note-link";
import { imageFilesFromDataTransfer } from "@/lib/note-images-api";
import type { KnownSource } from "@/lib/sources-api";
import { sourcesQueryKey } from "@/hooks/use-sources";
import { EMPTY_DOC, isTipTapDoc } from "@/lib/notes";
import { linkAddress } from "@/lib/url";
import { toast } from "@/store/toast";
import type { Source, TipTapDoc } from "@/types";
import { useQueryClient } from "@tanstack/react-query";

type RichTextEditorProps = {
  noteId: string;
  content: TipTapDoc | unknown;
  sources: Source[];
  sourcesReady?: boolean;
  editable?: boolean;
  /** `sources` are all the sources shown so far, including removed ones. */
  onUpdate: (
    content: TipTapDoc,
    plainText: string,
    sources: KnownSource[]
  ) => void;
  onReady?: (editor: Editor) => void;
  /** Expose upload helper to parent insert-image button */
  onUploadReady?: (upload: (files: File[]) => Promise<void>) => void;
};

/**
 * A source copied from another note becomes this note's own source. Sharing the
 * id would let one note delete the other's.
 */
function withOwnSources(
  slice: Slice,
  isOwn: (sourceId: string) => boolean
): Slice {
  function convert(fragment: Fragment): Fragment {
    const nodes: DocNode[] = [];
    fragment.forEach((node) => {
      nodes.push(
        node.type.name === "sourceBlock" && !isOwn(node.attrs.sourceId)
          ? node.type.create({ ...node.attrs, sourceId: crypto.randomUUID() })
          : node.copy(convert(node.content))
      );
    });
    return Fragment.from(nodes);
  }
  return new Slice(convert(slice.content), slice.openStart, slice.openEnd);
}

/** Word and Excel add a picture of the text they copy. The text is what counts. */
function hasFormattedText(data: DataTransfer | null): boolean {
  const html = data?.getData("text/html");
  if (!html) return false;
  const { body } = new DOMParser().parseFromString(html, "text/html");
  return Boolean(body.textContent?.trim());
}

export function RichTextEditor({
  noteId,
  content,
  sources,
  sourcesReady = true,
  editable = true,
  onUpdate,
  onReady,
  onUploadReady,
}: RichTextEditorProps) {
  const queryClient = useQueryClient();
  const onUpdateRef = useRef(onUpdate);
  const onReadyRef = useRef(onReady);
  const noteIdRef = useRef(noteId);
  const shownSourcesRef = useRef(new Map<string, KnownSource>());
  const hydratedRef = useRef(false);
  const uploadingRef = useRef(false);
  const editorInstanceRef = useRef<Editor | null>(null);

  onUpdateRef.current = onUpdate;
  onReadyRef.current = onReady;
  noteIdRef.current = noteId;

  /** Remember sources with all their details, so undo can bring them back. */
  const rememberSources = useCallback(
    (current: Editor) => {
      const saved = queryClient.getQueryData<Source[]>(sourcesQueryKey(noteId));
      current.state.doc.descendants((node) => {
        const id = node.attrs.sourceId;
        if (node.type.name !== "sourceBlock" || typeof id !== "string") return;
        const row = saved?.find((source) => source.id === id);
        if (!row && shownSourcesRef.current.has(id)) return;
        shownSourcesRef.current.set(
          id,
          row ?? {
            id,
            note_id: noteId,
            url: node.attrs.url,
            title: node.attrs.title,
          }
        );
      });
    },
    [noteId, queryClient]
  );

  const uploadImages = useCallback(async (files: File[]) => {
    const current = editorInstanceRef.current;
    if (!current || !current.isEditable || files.length === 0) return;
    if (uploadingRef.current) return;

    uploadingRef.current = true;
    try {
      await insertAndUploadImages(current, noteIdRef.current, files);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Couldn’t upload image",
        "error"
      );
      throw err;
    } finally {
      uploadingRef.current = false;
    }
  }, []);

  const uploadImagesRef = useRef(uploadImages);
  uploadImagesRef.current = uploadImages;

  const initialContent: JSONContent = isTipTapDoc(content)
    ? (content as JSONContent)
    : (EMPTY_DOC as JSONContent);

  const editor = useEditor({
    // Notes only render in the browser, so the text can be there from the start
    immediatelyRender: true,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2] },
        // Added below with its own settings
        link: false,
      }),
      Link.extend({
        excludes: "noteLink",
      }).configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: {
          class: "note-link",
        },
      }),
      NoteLink,
      NoteImage.configure({
        allowBase64: false,
        HTMLAttributes: {
          class: "note-image",
        },
      }),
      Placeholder.configure({
        placeholder: "Start writing…",
      }),
      SourceBlock,
    ],
    content: initialContent,
    editable,
    editorProps: {
      attributes: {
        class: "note-editor ProseMirror focus:outline-none",
      },
      transformPasted: (slice) =>
        withOwnSources(slice, (id) => shownSourcesRef.current.has(id)),
      handleClick: (_view, _pos, event) => {
        const target = event.target;
        const link =
          target instanceof Element && target.closest("a.note-link[href]");
        const address = link && linkAddress(link.getAttribute("href")!);
        if (!address) return false;
        event.preventDefault();
        window.open(address, "_blank", "noopener,noreferrer");
        return true;
      },
      handlePaste: (_view, event) => {
        const files = imageFilesFromDataTransfer(event.clipboardData);
        if (files.length === 0 || hasFormattedText(event.clipboardData)) return false;
        event.preventDefault();
        void uploadImagesRef.current(files);
        return true;
      },
      handleDrop: (_view, event, _slice, moved) => {
        if (moved) return false;
        const files = imageFilesFromDataTransfer(event.dataTransfer);
        if (files.length === 0) return false;
        event.preventDefault();
        void uploadImagesRef.current(files);
        return true;
      },
    },
    onCreate: ({ editor: current }) => {
      editorInstanceRef.current = current;
      rememberSources(current);
      onReadyRef.current?.(current);
    },
    onTransaction: ({ editor: current, transaction }) => {
      if (transaction.docChanged) rememberSources(current);
    },
    onUpdate: ({ editor: current }) => {
      onUpdateRef.current(
        current.getJSON() as TipTapDoc,
        current.getText({ blockSeparator: "\n" }),
        Array.from(shownSourcesRef.current.values())
      );
    },
  });

  useEffect(() => {
    editorInstanceRef.current = editor;
  }, [editor]);

  useEffect(() => {
    onUploadReady?.(uploadImages);
  }, [onUploadReady, uploadImages]);

  useEffect(() => {
    if (!editor) return;
    // Not an edit: without the second argument, merely opening a note saved it
    editor.setEditable(editable, false);
  }, [editor, editable]);

  useEffect(() => {
    if (!editor) return;
    onReadyRef.current?.(editor);
  }, [editor]);

  // Hydrate DB sources missing from the TipTap doc (one-time per mount)
  useEffect(() => {
    if (!editor || !sourcesReady || hydratedRef.current) return;

    const existing = collectSourceIdsFromDoc(editor.state.doc);
    const missing = sources.filter((s) => !existing.has(s.id));
    hydratedRef.current = true;

    // Now that the saved rows are here, take their details
    rememberSources(editor);
    if (missing.length === 0) return;

    const nodes = missing.map((s) => ({
      type: "sourceBlock",
      attrs: {
        sourceId: s.id,
        url: s.url,
        title: s.title,
      },
    }));

    editor
      .chain()
      .insertContentAt(editor.state.doc.content.size, nodes)
      .run();
  }, [editor, sources, sourcesReady, rememberSources]);

  const openImagePicker = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/webp,image/gif";
    input.multiple = true;
    input.onchange = () => {
      const files = input.files ? Array.from(input.files) : [];
      if (files.length) void uploadImages(files);
    };
    input.click();
  }, [uploadImages]);

  if (!editor) {
    return (
      <div className="min-h-[12rem] text-body text-muted-subtle/50">…</div>
    );
  }

  return (
    <div className="relative" data-wiki-link-root="">
      {editable ? (
        <EditorBubbleMenu editor={editor} onInsertImage={openImagePicker} />
      ) : null}
      <EditorContent editor={editor} />
      {editable ? (
        <WikiLinkMenu editor={editor} currentNoteId={noteId} />
      ) : null}
    </div>
  );
}
