"use client";

import type { Editor, JSONContent } from "@tiptap/react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Undo2, WandSparkles } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { NotePreview } from "@/components/review/NotePreview";
import { simplificationQueryKey, useSimplification } from "@/hooks/use-review";
import { sameJson, withoutPendingUploads } from "@/lib/notes";
import {
  applySimplified,
  countLostLinks,
  countWords,
  readNoteLines,
  toRequest,
} from "@/lib/review/note-lines";
import { recordSimplification, recordUndo, type Simplification } from "@/lib/review/review-api";
import type { Simplified } from "@/lib/review/simplify";
import { cn } from "@/lib/utils";
import { toast } from "@/store/toast";
import type { Note, TipTapDoc } from "@/types";

const TOOL =
  "inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs text-muted-subtle transition-colors duration-fast ease-out hover:bg-hover hover:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-60";
const PLAIN =
  "inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-sm text-foreground transition-colors duration-fast ease-out hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-60";
const PRIMARY =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-4 text-sm font-medium text-white transition-colors duration-fast ease-out hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-60";

/** Shorter than this, there is nothing to gain. */
const MIN_WORDS = 30;

const currentDoc = (editor: Editor) =>
  withoutPendingUploads(editor.getJSON() as TipTapDoc);

/** Goes through the editor, so it is saved like typing and can be undone like it. */
function replaceDoc(editor: Editor, doc: TipTapDoc) {
  editor.chain().setContent(doc as JSONContent, { emitUpdate: true }).run();
}

type SimplifyNoteProps = {
  note: Note;
  title: string;
  /** Null while the note can't be edited. */
  editor: Editor | null;
};

export function SimplifyNote({ note, title, editor }: SimplifyNoteProps) {
  const queryClient = useQueryClient();
  const { data: last } = useSimplification(note.id);
  const [open, setOpen] = useState(false);
  const [applied, setApplied] = useState<string | null>(null);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [undoing, setUndoing] = useState(false);

  const remember = (value: Simplification | null) =>
    queryClient.setQueryData(simplificationQueryKey(note.id), value);
  // Nothing to undo when the note already reads as it did before
  const canUndo = last && (applied === last.id || !sameJson(note.content, last.before));

  function handleOpen() {
    if (!editor) return;
    if (countWords(currentDoc(editor)) < MIN_WORDS) {
      toast("This note is already short.");
      return;
    }
    setOpen(true);
  }

  async function handleUse(before: TipTapDoc, after: TipTapDoc) {
    if (!editor || !sameJson(currentDoc(editor), before)) {
      throw new Error("The note changed in the meantime. Close this and simplify it again.");
    }
    // The original is stored before anything changes
    const saved = await recordSimplification(note.id, before, after).catch(() => {
      throw new Error("Couldn’t keep a copy of the original, so nothing was changed. Try again.");
    });
    // It may have been changed from another device while the copy was stored
    if (editor.isDestroyed || !sameJson(currentDoc(editor), before)) {
      void recordUndo(saved.id).catch(() => undefined);
      throw new Error("The note changed in the meantime. Close this and simplify it again.");
    }
    replaceDoc(editor, after);
    // The editor may tidy the note a little. Compare later edits with that.
    remember({ ...saved, after: currentDoc(editor) });
    setApplied(saved.id);
    setConfirmUndo(false);
    setOpen(false);
  }

  async function handleUndo(sure: boolean) {
    if (!editor || !last) return;
    if (!sure && !sameJson(currentDoc(editor), last.after)) {
      setConfirmUndo(true);
      return;
    }
    setUndoing(true);
    replaceDoc(editor, last.before);
    try {
      await recordUndo(last.id);
      await queryClient.invalidateQueries({ queryKey: simplificationQueryKey(note.id) });
    } catch (error) {
      // The note is back all the same. The button hides once that is saved.
      console.warn("Couldn’t record the undo", error);
    }
    setApplied(null);
    setConfirmUndo(false);
    setUndoing(false);
    toast("The original is back.", "success");
  }

  return (
    <>
      <button type="button" disabled={!editor} onClick={handleOpen} className={TOOL}>
        <WandSparkles className="size-3.5" strokeWidth={1.75} aria-hidden />
        Simplify
      </button>
      {canUndo ? (
        <button
          type="button"
          disabled={!editor || undoing}
          onClick={() => void handleUndo(false)}
          aria-label="Undo Simplify"
          title="Bring back the note as it was before Simplify"
          className={cn(TOOL, "text-accent hover:text-accent")}
        >
          <Undo2 className="size-3.5" strokeWidth={1.75} aria-hidden />
          Undo
        </button>
      ) : null}
      {canUndo && confirmUndo ? (
        <div
          role="alert"
          className="flex w-full flex-wrap items-center gap-1 rounded-lg border border-border bg-background px-3 py-1 text-sm text-foreground"
        >
          <p className="min-w-0 flex-1 basis-56 py-2">
            You have edited this note since. Undo also removes those edits.
          </p>
          <button type="button" onClick={() => setConfirmUndo(false)} className={PLAIN}>
            Keep edits
          </button>
          <button
            type="button"
            disabled={undoing}
            onClick={() => void handleUndo(true)}
            className={cn(PLAIN, "text-danger")}
          >
            Undo anyway
          </button>
        </div>
      ) : null}
      {open && editor ? (
        <SimplifyDialog
          title={title}
          getDoc={() => currentDoc(editor)}
          onUse={handleUse}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

type Result = { before: TipTapDoc; after: TipTapDoc };

function SimplifyDialog({
  title,
  getDoc,
  onUse,
  onClose,
}: {
  title: string;
  getDoc: () => TipTapDoc;
  onUse: (before: TipTapDoc, after: TipTapDoc) => Promise<void>;
  onClose: () => void;
}) {
  const headingId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState<"asking" | "saving" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [shown, setShown] = useState<"before" | "after">("after");

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function run(kind: "asking" | "saving", action: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Something went wrong. Try again.");
    }
    setBusy(null);
  }

  const ask = () =>
    run("asking", async () => {
      const before = getDoc();
      const lines = readNoteLines(before);
      const answer = await askGemini(toRequest(title, lines));
      setResult({ before, after: applySimplified(lines, answer) });
    });

  return (
    <dialog
      ref={dialog}
      aria-labelledby={headingId}
      onClose={onClose}
      className={cn(
        "m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] flex-col rounded-xl border border-border bg-surface p-0 text-foreground shadow-lg backdrop:bg-foreground/20 open:flex",
        result ? "h-[calc(100dvh-2rem)] max-w-5xl" : "max-w-md"
      )}
    >
      <div className="shrink-0 px-5 pt-5">
        <h2 id={headingId} className="text-[15px] font-medium">
          {result ? "Compare the two versions" : "Simplify this note"}
        </h2>
        {result ? (
          <LostLinks count={countLostLinks(result.before, result.after)} />
        ) : (
          <p className="mt-2 text-sm text-muted">
            Gemini writes a shorter version, and you compare the two before anything changes. This
            sends the note’s title and text to Google. Images and sources are not sent.
          </p>
        )}
      </div>

      {result ? (
        <>
          <div role="group" aria-label="Version" className="mx-5 mt-3 flex rounded-lg bg-background p-1 md:hidden">
            {(["before", "after"] as const).map((version) => (
              <button
                key={version}
                type="button"
                aria-pressed={shown === version}
                onClick={() => setShown(version)}
                className={cn(
                  "min-h-11 flex-1 rounded-md text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30",
                  shown === version ? "bg-surface font-medium shadow-sm" : "text-muted"
                )}
              >
                {version === "before" ? "Before" : "After"}
              </button>
            ))}
          </div>
          <div className="mt-3 grid min-h-0 flex-1 border-y border-border-subtle md:grid-cols-2 md:divide-x md:divide-border-subtle">
            <Version label="Before" doc={result.before} hidden={shown !== "before"} />
            <Version label="After" doc={result.after} hidden={shown !== "after"} />
          </div>
        </>
      ) : null}

      {error ? (
        <p role="alert" className="shrink-0 px-5 pt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <div className="flex shrink-0 flex-wrap justify-end gap-2 p-5 pt-4">
        <button
          type="button"
          disabled={busy === "saving"}
          onClick={() => dialog.current?.close()}
          className={PLAIN}
        >
          {result ? "Keep the original" : "Cancel"}
        </button>
        {result ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run("saving", () => onUse(result.before, result.after))}
            className={PRIMARY}
          >
            Use the shorter one
          </button>
        ) : (
          <button type="button" disabled={busy !== null} onClick={() => void ask()} className={PRIMARY}>
            {busy ? (
              <>
                <LoaderCircle className="mr-2 size-4 motion-safe:animate-spin" aria-hidden />
                Simplifying…
              </>
            ) : (
              "Send to Gemini and simplify"
            )}
          </button>
        )}
      </div>
    </dialog>
  );
}

function LostLinks({ count }: { count: number }) {
  return (
    <p className="mt-1 text-sm text-muted">
      {count === 0
        ? "Nothing changes until you choose. You can undo it later."
        : `${count === 1 ? "1 link is" : `${count} links are`} left out of the shorter version. You can undo it later.`}
    </p>
  );
}

function Version({ label, doc, hidden }: { label: string; doc: TipTapDoc; hidden: boolean }) {
  return (
    <section
      aria-label={label}
      className={cn("min-h-0 overflow-y-auto overscroll-contain px-5 py-4 md:block", hidden && "hidden")}
    >
      <p className="mb-2 text-[13px] text-muted">
        <span className="hidden md:inline">{label}, </span>
        {countWords(doc)} words
      </p>
      <NotePreview doc={doc} />
    </section>
  );
}

async function askGemini(request: ReturnType<typeof toRequest>): Promise<Simplified> {
  let response: Response;
  try {
    response = await fetch("/api/simplify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
  } catch {
    throw new Error("No connection. Check your signal and try again.");
  }
  const data = (await response.json().catch(() => null)) as (Simplified & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error ?? "Something went wrong. Try again.");
  return data;
}
