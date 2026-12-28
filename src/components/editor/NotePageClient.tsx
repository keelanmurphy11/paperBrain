"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { NoteEditor } from "@/components/editor/NoteEditor";
import { NoteEditorSkeleton } from "@/components/ui/Skeletons";
import { useAppNav } from "@/hooks/use-app-nav";
import { useCreateNote, useDraftsReady, useNote } from "@/hooks/use-notes";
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
  const createNote = useCreateNote();
  const searchParams = useSearchParams();
  const { goBack, openNote, router } = useAppNav();
  const setFocusTitleOnOpen = useUiStore((s) => s.setFocusTitleOnOpen);
  const lastFolderId = useUiStore((s) => s.lastFolderId);
  const setLastFolderId = useUiStore((s) => s.setLastFolderId);
  const setMobileHomePane = useUiStore((s) => s.setMobileHomePane);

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
    if (loadFailed) toast("Couldn’t load this note", "error");
  }, [loadFailed]);

  useEffect(() => {
    if (!noteMissing) return;
    const fallback = lastFolderId ? folderPath(lastFolderId) : HOME_PATH;
    router.replace(fallback);
  }, [noteMissing, lastFolderId, router]);

  async function handleCreateNote() {
    try {
      const created = await createNote.mutateAsync({
        folderId: lastFolderId ?? undefined,
      });
      openNote(created.id, { focusTitle: true });
    } catch (err) {
      console.error("Failed to create note", err);
      toast("Couldn’t create note. Try again.", "error");
    }
  }

  function handleBack() {
    // Prefer true history so All Notes → Note → Back returns to All Notes
    const fallback = note?.folder_id
      ? folderPath(note.folder_id)
      : HOME_PATH;
    if (!note?.folder_id) {
      setMobileHomePane("folders");
    }
    goBack(fallback);
  }

  // Keep skeleton while loading or while redirecting a missing note — no empty flash
  if (!draftsReady || noteMissing || (!note && !loadFailed)) {
    return <NoteEditorSkeleton className="w-full" />;
  }

  return (
    <NoteEditor
      note={note}
      editable={!checking}
      showBack
      onBack={handleBack}
      className="w-full"
      onCreateNote={() => void handleCreateNote()}
    />
  );
}
