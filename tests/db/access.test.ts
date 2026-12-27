import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addNote, asUser, createDatabase, createUser } from "../support/database";

describe("who can read and change notes", () => {
  let db: PGlite;
  let owner: string;
  let stranger: string;
  let noteId: string;

  beforeAll(async () => {
    db = await createDatabase();
    owner = await createUser(db);
    stranger = await createUser(db);
    noteId = await addNote(db, owner, {
      title: "Creatine",
      text: "5 g daily",
      tags: ["supplements"],
      sources: [{ url: "https://examine.com", title: "Examine" }],
    });
  });
  afterAll(() => db.close());

  it.each(["notes", "sources", "tags", "note_tags"])(
    "shows %s to the owner only",
    async (table) => {
      const count = (user: string) =>
        asUser(db, user, async (tx) => {
          const { rows } = await tx.query(`select * from ${table}`);
          return rows.length;
        });
      expect(await count(owner)).toBe(1);
      expect(await count(stranger)).toBe(0);
    }
  );

  it("stops a stranger changing or deleting a note", async () => {
    await asUser(db, stranger, async (tx) => {
      await tx.query("update notes set title = 'x' where id = $1", [noteId]);
      await tx.query("delete from notes where id = $1", [noteId]);
    });
    const { rows } = await db.query("select title from notes where id = $1", [
      noteId,
    ]);
    expect(rows).toEqual([{ title: "Creatine" }]);
  });

  it("stops a stranger adding a source to someone else's note", async () => {
    await expect(
      asUser(db, stranger, (tx) =>
        tx.query("insert into sources (note_id, url) values ($1, 'https://x.com')", [
          noteId,
        ])
      )
    ).rejects.toThrow(/row-level security/);
  });

  it("gives each new user one protected Inbox", async () => {
    const { rows } = await db.query(
      "select name from folders where user_id = $1 and is_inbox",
      [owner]
    );
    expect(rows).toEqual([{ name: "Inbox" }]);
    await expect(
      db.query("delete from folders where user_id = $1 and is_inbox", [owner])
    ).rejects.toThrow(/cannot be deleted/);
  });
});
