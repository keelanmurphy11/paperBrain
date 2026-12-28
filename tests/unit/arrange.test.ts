import { describe, expect, it } from "vitest";
import {
  applyNoteOrder,
  arrangeFolders,
  moveInOrder,
  placeFolder,
  type FolderDrop,
  type FolderRow,
} from "@/lib/arrange";
import type { Folder, NoteSummary } from "@/types";

const note = (id: string, updated_at: string) => ({ id, updated_at }) as NoteSummary;

describe("the order of notes", () => {
  it("shows notes not placed yet first, newest first, and ignores missing ids", () => {
    const notes = [note("a", "2026-01-01"), note("b", "2026-01-02"), note("c", "2026-01-03"), note("d", "2026-01-04")];
    expect(applyNoteOrder(notes, ["b", "gone", "a"]).map((n) => n.id)).toEqual(["d", "c", "b", "a"]);
  });

  it("moves a note to any place", () => {
    const all = ["a", "b", "c"];
    expect(moveInOrder(all, all, "a", 2)).toEqual(["b", "c", "a"]);
    expect(moveInOrder(all, all, "c", 0)).toEqual(["c", "a", "b"]);
    expect(moveInOrder(all, all, "a", 1)).toEqual(["b", "a", "c"]);
  });

  it("keeps notes hidden by a filter in place", () => {
    expect(moveInOrder(["a", "x", "b", "y", "c"], ["a", "b", "c"], "c", 1)).toEqual(["a", "c", "x", "b", "y"]);
    expect(moveInOrder(["x", "a", "b"], ["a", "b"], "b", 0)).toEqual(["x", "b", "a"]);
  });
});

describe("moving folders", () => {
  const make = (id: string, parent_id: string | null, position: number, is_inbox = false) =>
    ({ id, parent_id, position, is_inbox }) as Folder;
  const folders = [
    make("inbox", null, 0, true),
    make("gym", null, 1),
    make("legs", "gym", 1),
    make("arms", "gym", 2),
    make("food", null, 2),
    make("work", null, 3),
  ];
  const siblings = (parentId: string | null) =>
    folders.filter((f) => f.parent_id === parentId).sort((a, b) => a.position - b.position);
  // Gym open: gym, legs, arms, food, work
  const place = (id: string, drop: FolderDrop) => {
    const rows: FolderRow[] = folders
      .filter((f) => !f.is_inbox && f.id !== id && !(id === "gym" && f.parent_id))
      .map((folder) => ({ folder, depth: folder.parent_id ? 1 : 0, hasChildren: folder.id === "gym" }));
    return placeFolder(rows, siblings, id, drop);
  };

  it.each<[string, FolderDrop, string | null, string[]]>([
    ["work", { index: 0, depth: 0 }, null, ["work", "gym", "food"]],
    ["work", { index: 3, depth: 0 }, null, ["gym", "work", "food"]],
    ["gym", { index: 2, depth: 0 }, null, ["food", "work", "gym"]],
    ["food", { index: 1, depth: 1 }, "gym", ["food", "legs", "arms"]],
    ["food", { index: 2, depth: 1 }, "gym", ["legs", "food", "arms"]],
    ["legs", { index: 2, depth: 1 }, "gym", ["arms", "legs"]],
    ["legs", { index: 2, depth: 0 }, null, ["gym", "legs", "food", "work"]],
    ["legs", { into: "food" }, "food", ["legs"]],
    ["work", { into: "gym" }, "gym", ["legs", "arms", "work"]],
  ])("puts %s at %o", (id, drop, parentId, folderIds) => {
    expect(place(id, drop)).toEqual({ parentId, folderIds });
  });

  it("shows the result before it is saved", () => {
    const next = arrangeFolders(folders, { parentId: null, folderIds: ["gym", "legs", "food", "work"] });
    expect(next.find((f) => f.id === "legs")).toMatchObject({ parent_id: null, position: 2 });
    expect(next.find((f) => f.id === "inbox")).toMatchObject({ position: 0 });
  });
});
