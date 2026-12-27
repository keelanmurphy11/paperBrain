import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addNote, asUser, createDatabase, createUser } from "../support/database";

/** What search already does well. The search rebuild must keep all of it. */
describe("search_notes", () => {
  let db: PGlite;
  let owner: string;
  let stranger: string;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    db = await createDatabase();
    owner = await createUser(db);
    stranger = await createUser(db);
    ids.hypertrophy = await addNote(db, owner, {
      title: "Hypertrophy basics",
      text: "Train each muscle twice a week.",
      tags: ["fitness"],
      sources: [
        {
          url: "https://www.youtube.com/watch?v=abc",
          title: "Dr Andy Galpin: Build Strength | Huberman Lab",
        },
      ],
    });
    ids.creatine = await addNote(db, owner, {
      title: "Creatine",
      text: "5 g daily. Helps power output.",
      tags: ["supplements"],
    });
  });
  afterAll(() => db.close());

  const search = (user: string, query: string) =>
    asUser(db, user, async (tx) => {
      const { rows } = await tx.query<{ note_id: string }>(
        "select note_id from search_notes($1)",
        [query]
      );
      return rows.map((row) => row.note_id);
    });

  it.each([
    ["title", "creatine", "creatine"],
    ["note text", "power output", "creatine"],
    ["source title", "Huberman", "hypertrophy"],
    ["tag", "supplements", "creatine"],
  ])("finds a note by %s", async (_label, query, expected) => {
    expect(await search(owner, query)).toEqual([ids[expected]]);
  });

  it("returns nothing for a blank or unrelated search", async () => {
    expect(await search(owner, "  ")).toEqual([]);
    expect(await search(owner, "mortgage")).toEqual([]);
  });

  it("never returns another user's notes", async () => {
    expect(await search(stranger, "creatine")).toEqual([]);
  });
});
