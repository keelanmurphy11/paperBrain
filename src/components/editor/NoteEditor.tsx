"use client";

import { Download, Trash2 } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { AddSourceForm } from "@/components/editor/AddSourceForm";
import { SummariseSource } from "@/components/podcast/SummariseSource";
import { BacklinksSection } from "@/components/editor/BacklinksSection";
import { DeleteNoteDialog } from "@/components/editor/DeleteNoteDialog";
import { InsertImageButton } from "@/components/editor/InsertImageButton";
import { NoteFolderBreadcrumb } from "@/components/editor/NoteFolderBreadcrumb";
import { NoteTags } from "@/components/editor/NoteTags";
import { RichTextEditor } from "@/components/editor/RichTextEditor";
import { NoteReviewBar } from "@/components/review/NoteReviewBar";
import { SimplifyNote } from "@/components/review/SimplifyNote";
import { MobileBackHeader } from "@/components/layout/MobileBackHeader";
import { useAppNav } from "@/hooks/use-app-nav";
import { useFolders } from "@/hooks/use-folders";
import { useDeleteNote, useSaveState } from "@/hooks/use-notes";
import { useNoteSources } from "@/hooks/use-sources";
import { collectNoteLinkIdsFromContent } from "@/components/editor/extensions/note-link";
import { hasResult, registerOpenNote, withResult } from "@/lib/podcast/add-to-note";
import type { NoteResult } from "@/lib/podcast/types";
import { exportSingleNote } from "@/lib/export-notes";
import { folderPath, HOME_PATH } from "@/lib/navigation";
import type { SaveState } from "@/lib/note-saver";
import { getNoteSaver } from "@/lib/note-sync";
import {
  EMPTY_DOC,
  isTipTapDoc,
  sameJson,
  withoutPendingUploads,
} from "@/lib/notes";
import type { KnownSource } from "@/lib/sources-api";
import { toast } from "@/store/toast";
import { useUiStore } from "@/store/ui";
import type { Note, Source, TipTapDoc } from "@/types";
import { cn } from "@/lib/utils";
import type { Editor, JSONContent } from "@tiptap/react";
import { useRouter } from "next/navigation";

type NoteEditorProps = {
  note: Note | null;
  /** False while checking for a newer version of the note. */
  editable?: boolean;
  onBack?: () => void;
  showBack?: boolean;
  className?: string;
  onCreateNote?: () => void;
};

export function NoteEditor({
  note,
  editable = true,
  onBack,
  showBack = false,
  className,
  onCreateNote,
}: NoteEditorProps) {
  if (!note) {
    return (
      <section
        className={cn("flex h-full min-h-0 flex-col bg-surface", className)}
      >
        {showBack && onBack ? (
          <MobileBackHeader onBack={onBack} label="Back" />
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-editor px-4 pb-24 pt-6 md:px-12 md:pt-14">
            <EmptyEditorState onCreateNote={onCreateNote} />
          </div>
        </div>
      </section>
    );
  }

  return (
    <NoteEditorInner
      key={note.id}
      note={note}
      editable={editable}
      onBack={onBack}
      showBack={showBack}
      className={className}
    />
  );
}

function NoteEditorInner({
  note,
  editable,
  onBack,
  showBack = false,
  className,
}: {
  note: Note;
  editable: boolean;
  onBack?: () => void;
  showBack?: boolean;
  className?: string;
}) {
  const focusTitleOnOpen = useUiStore((s) => s.focusTitleOnOpen);
  const consumeFocusTitle = useUiStore((s) => s.consumeFocusTitle);
  const router = useRouter();
  const { openNote } = useAppNav();

  const deleteNote = useDeleteNote();
  const { data: folders = [] } = useFolders();
  const { data: sources = [], isFetchedAfterMount: sourcesLoaded } =
    useNoteSources(note.id);
  const saveState = useSaveState(note.id);

  const titleRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const uploadImagesRef = useRef<((files: File[]) => Promise<void>) | null>(
    null
  );
  // Edits that never reached the database come before the saved version
  const [initial] = useState(() => {
    const draft = getNoteSaver().pending(note.id);
    return {
      title: draft?.title ?? note.title,
      content:
        draft?.content ?? (isTipTapDoc(note.content) ? note.content : EMPTY_DOC),
      contentText: draft?.contentText ?? note.content_text,
    };
  });
  const [title, setTitle] = useState(initial.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [addSourceOpen, setAddSourceOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [editorReady, setEditorReady] = useState(false);

  const latestRef = useRef<{
    title: string;
    content: TipTapDoc;
    contentText: string;
    sources: KnownSource[];
  }>({ ...initial, sources: [] });
  /** The saved version this editor is showing. */
  const baseRef = useRef(note);

  function recordEdit(change: Partial<typeof latestRef.current>) {
    const latest = { ...latestRef.current, ...change };
    latestRef.current = latest;
    getNoteSaver().edit(baseRef.current, {
      title: latest.title,
      content: withoutPendingUploads(latest.content),
      contentText: latest.contentText,
      linkIds: Array.from(collectNoteLinkIdsFromContent(latest.content)),
      sources: latest.sources,
    });
  }

  useEffect(
    () =>
      getNoteSaver().onEvent((event) => {
        if (event.type === "saved" && event.note.id === note.id) {
          baseRef.current = event.note;
        }
      }),
    [note.id]
  );

  // Show edits made on another device, unless this one has edits of its own
  useEffect(() => {
    const base = baseRef.current;
    // Same-format timestamps from the database, so they compare as text
    if (note.updated_at <= base.updated_at) return;
    if (getNoteSaver().pending(note.id)) return;

    const editor = editorRef.current;
    const content = isTipTapDoc(note.content) ? note.content : EMPTY_DOC;
    if (!sameJson(note.content, base.content)) {
      // An image still uploading would lose its place
      const uploading = !sameJson(
        latestRef.current.content,
        withoutPendingUploads(latestRef.current.content)
      );
      if (!editor || uploading) return;
      const { from, to } = editor.state.selection;
      editor
        .chain()
        // Undo must not bring the older version back
        .setMeta("addToHistory", false)
        .setContent(content as JSONContent, { emitUpdate: false })
        .setTextSelection({ from, to })
        .run();
    }
    baseRef.current = note;
    latestRef.current = {
      ...latestRef.current,
      title: note.title,
      content,
      contentText: note.content_text,
    };
    setTitle(note.title);
  }, [note, editorReady]);

  // Finished summaries are added here while the note is open
  const addResultRef = useRef<(result: NoteResult) => boolean>(() => false);
  addResultRef.current = (result) => {
    const editor = editorRef.current;
    if (!editor || !editable) return false;
    const current = editor.getJSON() as TipTapDoc;
    if (!hasResult(current, result)) {
      // An image still uploading would lose its place
      if (!sameJson(current, withoutPendingUploads(current))) return false;
      const end = editor.state.doc.content.size;
      const next = withResult(current, result);
      const keptBefore = (next.content as unknown[]).length > result.blocks.length + 1;
      editor
        .chain()
        .insertContentAt(keptBefore ? end : { from: 0, to: end }, [
          ...(result.blocks as JSONContent[]),
          { type: "paragraph" },
        ])
        .run();
      if (!title.trim()) handleTitleInput(result.title);
      recordEdit({ sources: [{ ...result.source, note_id: note.id }] });
    }
    return true;
  };
  useEffect(
    () => registerOpenNote(note.id, (result) => addResultRef.current(result)),
    [note.id]
  );

  // Leaving the note: save without the usual pause
  useEffect(() => {
    const id = note.id;
    return () => void getNoteSaver().flush(id);
  }, [note.id]);

  useEffect(() => {
    if (!focusTitleOnOpen) return;
    const el = titleRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
    consumeFocusTitle();
  }, [focusTitleOnOpen, consumeFocusTitle]);

  function handleTitleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      editorRef.current?.commands.focus("end");
    }
  }

  function handleTitleInput(value: string) {
    setTitle(value);
    recordEdit({ title: value });
  }

  // Before paint, or a long title would push the note down once it is shown
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [title]);

  function handleSourceCreated(source: Source) {
    const editor = editorRef.current;
    if (!editor) return;

    editor
      .chain()
      .focus()
      .insertSourceBlock({
        sourceId: source.id,
        url: source.url,
        title: source.title,
      })
      .run();
  }

  async function handleConfirmDelete() {
    try {
      const folderId = note.folder_id;
      await deleteNote.mutateAsync(note.id);
      setConfirmDelete(false);
      router.replace(folderId ? folderPath(folderId) : HOME_PATH);
    } catch {
      toast("Couldn’t delete note", "error");
    }
  }

  async function handleExport() {
    setExporting(true);
    try {
      // Prefer live editor JSON so unsaved edits are included
      const liveContent =
        (editorRef.current?.getJSON() as TipTapDoc | undefined) ??
        latestRef.current.content;
      await exportSingleNote(
        {
          ...note,
          title,
          content: liveContent,
          content_text: latestRef.current.contentText,
        },
        folders
      );
      toast("Note exported", "success");
    } catch (err) {
      console.error(err);
      toast(
        err instanceof Error ? err.message : "Couldn’t export note",
        "error"
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <section
      className={cn("flex h-full min-h-0 flex-col bg-surface", className)}
    >
      <header className="flex shrink-0 items-center justify-between gap-2 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] md:px-4 md:pt-3">
        {showBack && onBack ? (
          <MobileBackHeader onBack={onBack} label="Back" />
        ) : (
          <div className="hidden md:block" />
        )}

        <div className="ml-auto flex items-center gap-2 pr-1">
          <SaveIndicator state={saveState} />
          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={exporting}
            aria-label="Export as markdown"
            title="Export as markdown"
            className="flex size-11 items-center justify-center rounded-lg text-muted-subtle transition-colors duration-fast ease-out hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-60"
          >
            <Download className="size-4" strokeWidth={1.75} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            aria-label="Delete note"
            className="flex size-11 items-center justify-center rounded-lg text-muted-subtle transition-colors duration-fast ease-out hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
          >
            <Trash2 className="size-4" strokeWidth={1.75} aria-hidden />
          </button>
        </div>
      </header>

      {saveState.otherVersion ? (
        <OtherVersionNotice
          title={saveState.otherVersion.title}
          onOpen={() => openNote(saveState.otherVersion!.noteId)}
          onDismiss={() => getNoteSaver().dismissOtherVersion(note.id)}
        />
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-editor px-4 pb-24 pt-4 md:px-12 md:pt-8">
          <NoteReviewBar noteId={note.id} />
          <NoteFolderBreadcrumb
            noteId={note.id}
            folderId={note.folder_id}
            className="mb-2"
          />

          <textarea
            ref={titleRef}
            value={title}
            readOnly={!editable}
            onChange={(e) => handleTitleInput(e.target.value)}
            onKeyDown={handleTitleKeyDown}
            placeholder="Untitled"
            rows={1}
            className="note-title w-full resize-none overflow-hidden bg-transparent text-title text-foreground placeholder:text-muted-subtle/70 focus:outline-none"
          />

          <NoteTags noteId={note.id} />

          <div className="mt-2 flex flex-wrap items-center gap-1">
            <SummariseSource noteId={note.id} />
            <AddSourceForm
              noteId={note.id}
              open={addSourceOpen}
              onOpenChange={setAddSourceOpen}
              onSourceCreated={handleSourceCreated}
            />
            <InsertImageButton
              onPickFiles={async (files) => {
                const upload = uploadImagesRef.current;
                if (!upload) {
                  toast("Editor isn’t ready yet", "error");
                  return;
                }
                await upload(files);
              }}
            />
            <SimplifyNote
              note={note}
              title={title}
              editor={editorReady && editable ? editorRef.current : null}
            />
          </div>

          <div className="mt-5">
            <RichTextEditor
              noteId={note.id}
              content={initial.content}
              editable={editable}
              sources={sources}
              sourcesReady={sourcesLoaded && editable}
              onReady={(editor) => {
                editorRef.current = editor;
                setEditorReady(true);
              }}
              onUploadReady={(upload) => {
                uploadImagesRef.current = upload;
              }}
              onUpdate={(content, contentText, shownSources) =>
                recordEdit({ content, contentText, sources: shownSources })
              }
            />
          </div>

          <BacklinksSection noteId={note.id} />
        </div>
      </div>

      <DeleteNoteDialog
        open={confirmDelete}
        noteTitle={title}
        busy={deleteNote.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </section>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  const { status, onDevice } = state;
  if (status === "idle") return null;

  const label =
    status === "saving"
      ? "Saving…"
      : status === "saved"
        ? "Saved"
        : onDevice
          ? "Saved on this device"
          : "Not saved yet";

  return (
    <span
      className={cn(
        "text-xs transition-opacity duration-normal ease-out",
        status === "waiting" && !onDevice ? "text-danger" : "text-muted-subtle"
      )}
      title={
        status === "waiting"
          ? "This will sync by itself when the connection is back"
          : undefined
      }
      aria-live="polite"
    >
      {label}
    </span>
  );
}

function OtherVersionNotice({
  title,
  onOpen,
  onDismiss,
}: {
  title: string;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      className="mx-4 mt-2 shrink-0 rounded-lg border border-border bg-background px-3.5 pb-1 pt-3 text-sm text-foreground md:mx-auto md:w-full md:max-w-editor"
    >
      <p>
        This note was also changed on another device. That version was kept as
        “{title}”.
      </p>
      <div className="mt-1 flex gap-1">
        <button
          type="button"
          onClick={onOpen}
          className="min-h-11 rounded-md px-2 text-accent transition-colors duration-fast ease-out hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
        >
          Open other version
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="min-h-11 rounded-md px-2 text-muted transition-colors duration-fast ease-out hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}

function EmptyEditorState({ onCreateNote }: { onCreateNote?: () => void }) {
  return (
    <div className="select-none py-8">
      <p className="text-title text-muted-subtle/70">Nothing selected</p>
      <p className="mt-3 max-w-sm text-body text-muted-subtle/70">
        Select a note from the list, or create one to start writing.
      </p>
      {onCreateNote ? (
        <button
          type="button"
          onClick={onCreateNote}
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-4 text-sm font-medium text-white transition-colors duration-fast ease-out hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          New note
        </button>
      ) : null}
    </div>
  );
}
