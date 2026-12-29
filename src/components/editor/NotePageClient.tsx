"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { NoteEditor } from "@/components/editor/NoteEditor";
import { MobileBackHeader } from "@/components/layout/MobileBackHeader";
import { NoteEditorSkeleton } from "@/components/ui/Skeletons";
import { useAppNav } from "@/hooks/use-app-nav";
import { useDraftsReady, useNote } from "@/hooks/use-notes";
import { folderPath, HOME_PATH } from "@/lib/navigation";
import { getNoteSaver } from "@/lib/note-sync";
import { toast } from "@/store/toast";
import { useUiStore } from "@/store/ui";

/** Longest wait for the newest version before editing the one we have. */
const MAX_CHECK_TIME = 3_000;

type NotePageClientProps = {
  noteId: string;
};

export function NotePageClient({ noteId }: NotePageClientProps) {
  return (
    <Suspense fallback={<NoteEditorSkeleton className="w-full" />}>
      <NotePageInner key={noteId} noteId={noteId} />
    </Suspense>
  );
}

function NotePageInner({ noteId }: NotePageClientProps) {
  const draftsReady = useDraftsReady();
  const query = useNote(noteId);
  const [checkTimedOut, setCheckTimedOut] = useState(false);
  const deletedRef = useRef(false);
  const searchParams = useSearchParams();
  const { goBack, router } = useAppNav();
  const setFocusTitleOnOpen = useUiStore((s) => s.setFocusTitleOnOpen);
  const lastFolderId = useUiStore((s) => s.lastFolderId);
  const setLastFolderId = useUiStore((s) => s.setLastFolderId);

  // Edits still on this device open even if the note itself can't be loaded
  const draft = draftsReady ? getNoteSaver().pending(noteId) : null;
  const note = query.data ?? draft?.base ?? null;
  const noteMissing = draftsReady && query.isSuccess && !query.isFetching && !note;
  const loadFailed = !note && query.isError;

  // Typing into an old copy would clash with newer edits, so look first
  const checking =
    !draft && !checkTimedOut && query.isFetching && !query.isFetchedAfterMount;

  useEffect(() => {
    const timer = window.setTimeout(
      () => setCheckTimedOut(true),
      MAX_CHECK_TIME
    );
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (note?.folder_id) setLastFolderId(note.folder_id);
  }, [note?.folder_id, setLastFolderId]);

  useEffect(() => {
    if (searchParams.get("focus") === "title") {
      setFocusTitleOnOpen(true);
    }
  }, [searchParams, setFocusTitleOnOpen]);

  useEffect(() => {
    if (!noteMissing) return;
    // Deleted here: handleDeleted already goes back
    if (deletedRef.current) return;
    toast("That note was deleted. It may still be in the bin.", "info", {
      key: "missing-note",
    });
    const fallback = lastFolderId ? folderPath(lastFolderId) : HOME_PATH;
    router.replace(fallback);
  }, [noteMissing, lastFolderId, router]);

  function handleDeleted() {
    deletedRef.current = true;
    handleBack();
  }

  function handleBack() {
    // Prefer true history so All Notes → Note → Back returns to All Notes
    const fallback = note?.folder_id
      ? folderPath(note.folder_id)
      : HOME_PATH;
    goBack(fallback);
  }

  // Keep skeleton while loading or while redirecting a missing note — no empty flash
  if (!draftsReady || noteMissing || (!note && !loadFailed)) {
    return <NoteEditorSkeleton className="w-full" />;
  }

  if (!note) {
    return <NoteLoadError onBack={handleBack} onRetry={() => void query.refetch()} />;
  }

  return (
    <NoteEditor
      note={note}
      editable={!checking}
      showBack
      onBack={handleBack}
      className="w-full"
      onDeleted={handleDeleted}
    />
  );
}

function NoteLoadError({ onBack, onRetry }: { onBack: () => void; onRetry: () => void }) {
  return (
    <section className="flex h-full min-h-0 w-full flex-col bg-surface">
      <header className="shrink-0 px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <MobileBackHeader onBack={onBack} label="Back" />
      </header>
      <div role="alert" className="mx-auto w-full max-w-editor px-4 pt-6 md:px-12 md:pt-14">
        <p className="text-title text-foreground">Couldn’t load this note</p>
        <p className="mt-3 text-body text-muted">
          Check your connection. The note itself is safe.
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-4 text-sm font-medium text-white transition-colors duration-fast ease-out hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          Try again
        </button>
      </div>
    </section>
  );
}
