import { sameJson } from "@/lib/notes";
import type { KnownSource } from "@/lib/sources-api";
import type { Note, TipTapDoc } from "@/types";

/** Edits that the database doesn't have yet. */
export type NoteDraft = {
  noteId: string;
  /** The saved version these edits were made to. */
  base: Note;
  title: string;
  content: TipTapDoc;
  contentText: string;
  /** Notes this one links to. */
  linkIds: string[];
  /** Sources the editor has shown, including removed ones. */
  sources: KnownSource[];
  /** Goes up with every edit. */
  revision: number;
  /** Sent, but we don't know yet whether it arrived. */
  attempt?: Version | null;
  /** The note that keeps another device's version, once it has an id. */
  copy?: { id: string; ofVersion: string };
};

export type NoteChange = Pick<
  NoteDraft,
  "title" | "content" | "contentText" | "linkIds" | "sources"
>;

type Version = { title: string; content: unknown };

export type SaverBackend = {
  /** Save over the expected version only. Null when that version is gone. */
  update(draft: NoteDraft): Promise<Note | null>;
  fetch(noteId: string): Promise<Note | null>;
  /** Take a note out of the bin. Null when it isn't there. */
  restore(noteId: string): Promise<Note | null>;
  /** Put a note back that was deleted for good elsewhere. */
  recreate(draft: NoteDraft): Promise<Note>;
  /** Save another device's version as a new note. Safe to repeat. */
  createCopy(id: string, note: Note): Promise<{ title: string }>;
  syncDetails(draft: NoteDraft): Promise<void>;
};

/** Storage on this device, for edits that outlive the page. */
export type DraftStore = {
  load(): Promise<NoteDraft[]>;
  save(draft: NoteDraft): Promise<void>;
  remove(noteId: string): Promise<void>;
};

export type SaveState = {
  /** `waiting` means the last try failed and another one is coming. */
  status: "idle" | "saving" | "saved" | "waiting";
  /** The unsaved edits are stored on this device. */
  onDevice: boolean;
  /** Where another device's version of this note was kept. */
  otherVersion: { noteId: string; title: string } | null;
};

export type SaverEvent =
  | { type: "saved"; note: Note }
  | { type: "other-version"; noteId: string }
  | { type: "recreated"; noteId: string };

const SAVE_DELAY = 800;
const RETRY_DELAY = 2_000;
const MAX_RETRY_DELAY = 60_000;
const REQUEST_TIMEOUT = 20_000;
const STORAGE_TIMEOUT = 3_000;
const IDLE: SaveState = { status: "idle", onDevice: false, otherVersion: null };

function sameVersion(a: Version, b: Version): boolean {
  return a.title === b.title && sameJson(a.content, b.content);
}

/** Work that never answers must not block later saves. */
function withTimeout<T>(work: Promise<T>, limit = REQUEST_TIMEOUT): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("This took too long")),
      limit
    );
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/**
 * Saves notes in the background, independent of which page is open.
 *
 * Every edit is stored on the device first and stays there until the database
 * has it. A save only replaces the version it was based on. If another device
 * changed the note in the meantime, that version is kept as a separate note.
 */
export class NoteSaver {
  /** Resolves once edits left over from an earlier visit are loaded. */
  readonly ready: Promise<void>;
  isReady = false;

  private drafts = new Map<string, NoteDraft>();
  private states = new Map<string, SaveState>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private running = new Map<string, Promise<void>>();
  private queuedWrites = new Map<string, Promise<void>>();
  private lastWrites = new Map<string, Promise<void>>();
  private failures = new Map<string, number>();
  private deleting = new Set<string>();
  private listeners = new Set<() => void>();
  private eventListeners = new Set<(event: SaverEvent) => void>();
  private revision = 0;

  constructor(
    private backend: SaverBackend,
    private store: DraftStore
  ) {
    this.ready = this.load();
  }

  private async load() {
    try {
      for (const draft of await withTimeout(
        this.store.load(),
        STORAGE_TIMEOUT
      )) {
        if (this.drafts.has(draft.noteId)) continue;
        this.drafts.set(draft.noteId, { ...draft, revision: ++this.revision });
        this.setState(draft.noteId, { status: "saving", onDevice: true });
      }
    } catch (error) {
      console.error("Couldn’t read unsaved edits from this device", error);
    }
    this.isReady = true;
    this.notify();
  }

  /** Edits to this note that aren't saved yet. */
  pending(noteId: string): NoteDraft | null {
    return this.drafts.get(noteId) ?? null;
  }

  state(noteId: string): SaveState {
    return this.states.get(noteId) ?? IDLE;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  onEvent(listener: (event: SaverEvent) => void) {
    this.eventListeners.add(listener);
    return () => void this.eventListeners.delete(listener);
  }

  /** Record an edit. `base` is the saved version the editor was showing. */
  edit(base: Note, change: NoteChange) {
    const noteId = base.id;
    const current = this.drafts.get(noteId);
    const sources = new Map(current?.sources.map((s) => [s.id, s]));
    for (const source of change.sources) sources.set(source.id, source);

    this.drafts.set(noteId, {
      ...(current ?? { noteId, base }),
      ...change,
      sources: Array.from(sources.values()),
      revision: ++this.revision,
    });
    this.setState(noteId, { status: "saving" });
    void this.persist(noteId);
    this.schedule(noteId, SAVE_DELAY);
  }

  /** Save now rather than after the usual pause. */
  async flush(noteId: string): Promise<void> {
    await this.ready;
    clearTimeout(this.timers.get(noteId));
    this.timers.delete(noteId);
    const active = this.running.get(noteId);
    if (active) return active;
    if (!this.drafts.has(noteId)) return;

    const run = this.run(noteId).finally(() => this.running.delete(noteId));
    this.running.set(noteId, run);
    return run;
  }

  async flushAll(): Promise<void> {
    await this.ready;
    await Promise.all(Array.from(this.drafts.keys(), (id) => this.flush(id)));
  }

  /** Delete a note without its unsaved edits bringing it back. */
  async whileDeleting(noteId: string, remove: () => Promise<void>) {
    this.deleting.add(noteId);
    try {
      await remove();
      this.discard(noteId);
    } catch (error) {
      if (this.drafts.has(noteId)) this.schedule(noteId, SAVE_DELAY);
      throw error;
    } finally {
      this.deleting.delete(noteId);
    }
  }

  dismissOtherVersion(noteId: string) {
    this.setState(noteId, { otherVersion: null });
  }

  private discard(noteId: string) {
    clearTimeout(this.timers.get(noteId));
    this.timers.delete(noteId);
    this.drafts.delete(noteId);
    this.failures.delete(noteId);
    this.states.delete(noteId);
    void this.persist(noteId);
    this.notify();
  }

  private async run(noteId: string): Promise<void> {
    try {
      // More than a few rounds means something other than a second device is wrong
      for (let round = 0; round < 5; round++) {
        const draft = this.drafts.get(noteId);
        if (!draft || this.deleting.has(noteId)) return;
        this.setState(noteId, { status: "saving" });

        const saved = await this.save(draft);
        if (!saved) continue;
        this.patch(noteId, { base: saved, attempt: null });
        await withTimeout(this.backend.syncDetails(draft));

        const latest = this.drafts.get(noteId);
        if (!latest) return;
        this.failures.delete(noteId);
        if (latest.revision === draft.revision) {
          this.drafts.delete(noteId);
          this.setState(noteId, { status: "saved", onDevice: false });
        } else {
          this.schedule(noteId, SAVE_DELAY);
        }
        void this.persist(noteId);
        this.emit({ type: "saved", note: saved });
        return;
      }
      throw new Error("The note kept changing while it was being saved");
    } catch (error) {
      if (!this.drafts.has(noteId)) return;
      console.warn("Note not saved yet, will retry", error);
      const failures = (this.failures.get(noteId) ?? 0) + 1;
      this.failures.set(noteId, failures);
      this.setState(noteId, { status: "waiting" });
      void this.persist(noteId);
      this.schedule(
        noteId,
        Math.min(RETRY_DELAY * 2 ** (failures - 1), MAX_RETRY_DELAY)
      );
    }
  }

  /** One try. Null means the saved version moved on: go again from the new one. */
  private async save(draft: NoteDraft): Promise<Note | null> {
    const { noteId, base } = draft;

    if (draft.attempt) {
      // The last answer never came. Our own save must not look like a conflict.
      const remote = await withTimeout(this.backend.fetch(noteId));
      const arrived = remote !== null && sameVersion(remote, draft.attempt);
      this.patch(noteId, { attempt: null, ...(arrived ? { base: remote } : {}) });
      if (arrived) return null;
    }

    this.patch(noteId, {
      attempt: { title: draft.title, content: draft.content },
    });
    await this.persist(noteId);

    const saved = await withTimeout(this.backend.update(draft));
    if (saved) return saved;

    let remote = await withTimeout(this.backend.fetch(noteId));
    if (this.deleting.has(noteId) || !this.drafts.has(noteId)) return null;
    if (!remote) {
      // Deleted on another device, but these edits are newer
      remote = await withTimeout(this.backend.restore(noteId));
      const recreated = remote
        ? null
        : await withTimeout(this.backend.recreate(draft));
      this.emit({ type: "recreated", noteId });
      if (!remote) return recreated;
    }
    if (sameVersion(remote, draft)) return remote;
    // Moving a note to another folder also changes its version, but not its text
    if (!sameVersion(remote, base)) await this.keepOtherVersion(draft, remote);
    this.patch(noteId, { base: remote, attempt: null });
    return null;
  }

  private async keepOtherVersion(draft: NoteDraft, remote: Note) {
    const { noteId } = draft;
    const copy =
      draft.copy?.ofVersion === remote.updated_at
        ? draft.copy
        : { id: crypto.randomUUID(), ofVersion: remote.updated_at };
    // Remember the id first, so a retry doesn't make a second copy
    this.patch(noteId, { copy });
    await this.persist(noteId);

    const { title } = await withTimeout(this.backend.createCopy(copy.id, remote));
    this.setState(noteId, { otherVersion: { noteId: copy.id, title } });
    this.emit({ type: "other-version", noteId });
  }

  private patch(noteId: string, change: Partial<NoteDraft>) {
    const draft = this.drafts.get(noteId);
    if (draft) this.drafts.set(noteId, { ...draft, ...change });
  }

  private schedule(noteId: string, delay: number) {
    clearTimeout(this.timers.get(noteId));
    this.timers.set(
      noteId,
      setTimeout(() => void this.flush(noteId), delay)
    );
  }

  /** Bring the copy on this device up to date. Writes happen one at a time. */
  private persist(noteId: string): Promise<void> {
    const queued = this.queuedWrites.get(noteId);
    if (queued) return queued;

    const write = (this.lastWrites.get(noteId) ?? Promise.resolve()).then(
      async () => {
        this.queuedWrites.delete(noteId);
        const draft = this.drafts.get(noteId);
        try {
          await withTimeout(
            draft ? this.store.save(draft) : this.store.remove(noteId),
            STORAGE_TIMEOUT
          );
          if (this.drafts.has(noteId)) this.setState(noteId, { onDevice: true });
        } catch (error) {
          console.error("Couldn’t store edits on this device", error);
          if (this.drafts.has(noteId)) this.setState(noteId, { onDevice: false });
        }
      }
    );
    this.queuedWrites.set(noteId, write);
    this.lastWrites.set(noteId, write);
    return write;
  }

  private setState(noteId: string, change: Partial<SaveState>) {
    const current = this.state(noteId);
    const next = { ...current, ...change };
    if (sameJson(current, next)) return;
    this.states.set(noteId, next);
    this.notify();
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }

  private emit(event: SaverEvent) {
    for (const listener of this.eventListeners) listener(event);
  }
}
