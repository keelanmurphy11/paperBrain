import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NoteSaver,
  type DraftStore,
  type NoteDraft,
  type SaverBackend,
} from "@/lib/note-saver";
import type { Note, TipTapDoc } from "@/types";

const doc = (text: string): TipTapDoc => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});
const change = (text: string) => ({
  title: "Creatine",
  content: doc(text),
  contentText: text,
  linkIds: [],
  sources: [],
});

/** A database with one note, which can go offline or lose its answers. */
function createServer() {
  let clock = 0;
  const now = () => new Date(Date.UTC(2026, 0, 1, 0, 0, ++clock)).toISOString();
  const notes = new Map<string, Note>();
  const server = {
    notes,
    bin: new Map<string, Note>(),
    offline: false,
    loseAnswer: false,
    details: vi.fn(async () => {}),
    write(id: string, text: string, extra: Partial<Note> = {}) {
      const note: Note = {
        id,
        title: "Creatine",
        content: doc(text),
        content_text: text,
        created_at: now(),
        updated_at: now(),
        user_id: "me",
        folder_id: "inbox",
        ...extra,
      };
      notes.set(id, note);
      return note;
    },
  };
  const reach = () => {
    if (server.offline) throw new TypeError("Failed to fetch");
  };
  const backend: SaverBackend = {
    async update(draft) {
      reach();
      const note = notes.get(draft.noteId);
      if (note?.updated_at !== draft.base.updated_at) return null;
      const saved = server.write(draft.noteId, draft.contentText);
      if (server.loseAnswer) {
        server.loseAnswer = false;
        throw new TypeError("Load failed");
      }
      return saved;
    },
    async fetch(id) {
      reach();
      return notes.get(id) ?? null;
    },
    async restore(id) {
      reach();
      const note = server.bin.get(id) ?? null;
      if (note) notes.set(id, note);
      server.bin.delete(id);
      return note;
    },
    async recreate(draft) {
      reach();
      return server.write(draft.noteId, draft.contentText);
    },
    async createCopy(id, note) {
      reach();
      server.write(id, note.content_text, { title: "Copy" });
      return { title: "Copy" };
    },
    syncDetails: server.details,
  };
  return { server, backend };
}

function createDevice(): DraftStore & { kept: Map<string, NoteDraft> } {
  const kept = new Map<string, NoteDraft>();
  return {
    kept,
    load: async () => structuredClone(Array.from(kept.values())),
    save: async (draft) => void kept.set(draft.noteId, structuredClone(draft)),
    remove: async (id) => void kept.delete(id),
  };
}

const texts = (notes: Map<string, Note>) =>
  Array.from(notes.values(), (note) => note.content_text).sort();

describe("NoteSaver", () => {
  let { server, backend } = createServer();
  let device = createDevice();
  let saver: NoteSaver;
  let base: Note;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    ({ server, backend } = createServer());
    device = createDevice();
    base = server.write("n", "old");
    saver = new NoteSaver(backend, device);
    await saver.ready;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("saves after a pause and clears the copy on the device", async () => {
    saver.edit(base, change("new"));
    await vi.advanceTimersByTimeAsync(100);
    expect(device.kept.get("n")?.contentText).toBe("new");
    expect(texts(server.notes)).toEqual(["old"]);

    await vi.advanceTimersByTimeAsync(1000);
    expect(texts(server.notes)).toEqual(["new"]);
    expect(saver.state("n").status).toBe("saved");
    expect(device.kept.size).toBe(0);
  });

  it("keeps both versions when another device changed the note", async () => {
    server.write("n", "from the laptop");
    saver.edit(base, change("from the phone"));
    await vi.advanceTimersByTimeAsync(1000);

    expect(server.notes.get("n")?.content_text).toBe("from the phone");
    expect(texts(server.notes)).toEqual(["from the laptop", "from the phone"]);
    const other = saver.state("n").otherVersion;
    expect(server.notes.get(other!.noteId)?.content_text).toBe("from the laptop");
  });

  it("makes one copy even if the connection drops halfway", async () => {
    server.write("n", "from the laptop");
    const copy = backend.createCopy;
    let lost = false;
    backend.createCopy = async (id, note) => {
      const made = await copy(id, note);
      if (!lost) {
        lost = true;
        throw new TypeError("Load failed");
      }
      return made;
    };
    saver.edit(base, change("from the phone"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(texts(server.notes)).toEqual(["from the laptop", "from the phone"]);
  });

  it("treats a move to another folder as no conflict", async () => {
    server.write("n", "old", { folder_id: "health" });
    saver.edit(base, change("new"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(texts(server.notes)).toEqual(["new"]);
  });

  it("doesn't mistake its own save for another device", async () => {
    server.loseAnswer = true;
    saver.edit(base, change("first"));
    await vi.advanceTimersByTimeAsync(900);
    expect(saver.state("n").status).toBe("waiting");
    saver.edit(base, change("first and second"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(texts(server.notes)).toEqual(["first and second"]);
  });

  it("retries by itself once the signal is back", async () => {
    server.offline = true;
    saver.edit(base, change("written offline"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(saver.state("n")).toMatchObject({ status: "waiting", onDevice: true });

    server.offline = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(texts(server.notes)).toEqual(["written offline"]);
    expect(saver.state("n").status).toBe("saved");
  });

  it("sends edits left behind when the app was closed", async () => {
    server.offline = true;
    saver.edit(base, change("written offline"));
    await vi.advanceTimersByTimeAsync(1000);

    const { backend: later, server: online } = createServer();
    online.notes.set("n", server.notes.get("n")!);
    const reopened = new NoteSaver(later, device);
    await reopened.flushAll();
    expect(texts(online.notes)).toEqual(["written offline"]);
    expect(device.kept.size).toBe(0);
  });

  it("saves edits typed while a save is on its way", async () => {
    const update = backend.update;
    backend.update = async (draft) => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      return update(draft);
    };
    saver.edit(base, change("one"));
    await vi.advanceTimersByTimeAsync(1500);
    saver.edit(base, change("one two"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(texts(server.notes)).toEqual(["one two"]);
  });

  it("gives up on a request that never answers and tries again", async () => {
    const update = backend.update;
    let calls = 0;
    backend.update = (draft) =>
      ++calls === 1 ? new Promise(() => {}) : update(draft);
    saver.edit(base, change("new"));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(texts(server.notes)).toEqual(["new"]);
  });

  it("brings back a note deleted on another device while it was edited", async () => {
    server.notes.clear();
    saver.edit(base, change("still needed"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(texts(server.notes)).toEqual(["still needed"]);
  });

  it("takes a note out of the bin when it was edited here meanwhile", async () => {
    server.bin.set("n", server.notes.get("n")!);
    server.notes.clear();
    saver.edit(base, change("still needed"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(texts(server.notes)).toEqual(["still needed"]);
    expect(server.bin.size).toBe(0);
  });

  it("keeps edits another device made before it binned the note", async () => {
    server.bin.set("n", server.write("n", "other device"));
    server.notes.clear();
    saver.edit(base, change("this device"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(texts(server.notes).sort()).toEqual(["other device", "this device"]);
  });

  it("doesn't bring back a note deleted here", async () => {
    saver.edit(base, change("unwanted"));
    await saver.whileDeleting("n", async () => {
      await vi.advanceTimersByTimeAsync(2000);
      server.notes.delete("n");
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.notes.size).toBe(0);
    expect(device.kept.size).toBe(0);
  });
});
