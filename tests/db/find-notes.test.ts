import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addNote, asUser, createDatabase, createUser } from "../support/database";
import type { NoteKey } from "../search/corpus";
import { addSampleNotes, findNotes, readSavedPassages } from "../search/library";
import { QUERIES, type SampleQuery } from "../search/queries";

type Search = (query: string) => ReturnType<typeof findNotes>;

async function check(search: Search, [query, want, allow = []]: SampleQuery, weaker = false) {
  const found = await search(query);
  const main = found.filter((note) => !note.possible).map((note) => note.key);
  const accepted = weaker ? found.map((note) => note.key) : main;
  expect({
    missing: want.filter((key) => !accepted.includes(key)),
    unrelated: main.filter((key) => !want.includes(key) && !allow.includes(key)),
  }).toEqual({ missing: [], unrelated: [] });
  if (want.length > 0 && !weaker) {
    expect(main.slice(0, 3).some((key) => want.includes(key))).toBe(true);
  }
}

describe("find_notes on the sample notes", () => {
  let db: PGlite;
  let owner: string;
  let keys: Map<string, NoteKey>;

  beforeAll(async () => {
    db = await createDatabase();
    owner = await createUser(db);
    keys = await addSampleNotes(db, owner);
    await readSavedPassages(db, owner);
  });
  afterAll(() => db.close());

  describe.each(Object.entries(QUERIES))("%s", (group, queries) => {
    it.each(queries.map((sample) => [sample[0], sample] as const))("%s", (_query, sample) =>
      check((query) => findNotes(db, owner, keys, query), sample, group === "weaker")
    );
  });

  describe.each(["people", "shows", "typos", "part words", "exact", "nothing"])(
    "without the model: %s",
    (group) => {
      it.each(QUERIES[group].map((sample) => [sample[0], sample] as const))(
        "%s",
        (_query, sample) =>
          check((query) => findNotes(db, owner, keys, query, { meaning: false }), sample)
      );
    }
  );

  it("offers notes that use another word for the subject", async () => {
    const found = await findNotes(db, owner, keys, "death");
    expect(found.find((note) => note.key === "famine")).toMatchObject({ possible: true });
  });

  it("shows the passage of a long note that matched", async () => {
    const [first] = await findNotes(db, owner, keys, "cholesterol");
    expect(first).toMatchObject({ key: "longevity", via: ["content"] });
    expect(first.snippet).toContain("LDL <mark>cholesterol</mark>");
  });
});

describe("find_notes on notes without sources or tags", () => {
  let db: PGlite;
  let owner: string;
  let keys: Map<string, NoteKey>;

  beforeAll(async () => {
    db = await createDatabase();
    owner = await createUser(db);
    keys = await addSampleNotes(db, owner, { bare: true });
    await readSavedPassages(db, owner);
  });
  afterAll(() => db.close());

  it.each(QUERIES.topics.map((sample) => [sample[0], sample] as const))(
    "%s",
    (_query, sample) => check((query) => findNotes(db, owner, keys, query), sample)
  );
});

describe("the search index", () => {
  let db: PGlite;
  let owner: string;
  let noteId: string;

  beforeAll(async () => {
    db = await createDatabase();
    owner = await createUser(db);
    noteId = await addNote(db, owner, {
      title: "Sleep",
      text: "Cool room\nDark room",
      folder: "Health",
    });
  });
  afterAll(() => db.close());

  const search = (query: string, user = owner, folder: string | null = null) =>
    asUser(db, user, async (tx) => {
      const { rows } = await tx.query<{ note_id: string }>(
        "select note_id from find_notes($1, null, 25, $2)",
        [query, folder]
      );
      return rows.map((row) => row.note_id);
    });
  const passages = async () =>
    (
      await db.query<{ input: string; unread: boolean }>(
        "select input, embedding is null as unread from note_passages where note_id = $1",
        [noteId]
      )
    ).rows;
  const asOwner = (sql: string, values: unknown[] = []) =>
    asUser(db, owner, (tx) => tx.query(sql, values));

  it("follows edits, new sources and folder names, and leaves the note alone", async () => {
    const before = await db.query("select * from notes where id = $1", [noteId]);
    expect(await search("sleep")).toEqual([noteId]);
    expect(await search("walker")).toEqual([]);

    await asOwner(
      "insert into sources (note_id, url, title, guests) values ($1, 'https://x.com', 'CEO', '{Matt Walker}')",
      [noteId]
    );
    expect(await search("walker")).toEqual([noteId]);
    await asOwner("update folders set name = 'Wellbeing' where name = 'Health'");
    expect(await search("wellbeing")).toEqual([noteId]);
    expect((await db.query("select * from notes where id = $1", [noteId])).rows).toEqual(
      before.rows
    );

    await asOwner("update notes set content_text = 'Magnesium' where id = $1", [noteId]);
    expect(await search("magnesium")).toEqual([noteId]);
    expect(await search("cool room")).toEqual([]);
  });

  it("re-reads only the passages that changed", async () => {
    const long = (word: string) => `${word} `.repeat(45).trim();
    const text = (...words: string[]) => words.map(long).join("\n");
    await asOwner("update notes set content_text = $2 where id = $1", [
      noteId,
      text("alpha", "bravo"),
    ]);
    await search("sleep");
    expect(await passages()).toHaveLength(2);
    await db.query("update note_passages set embedding = array_fill(1, array[384])::vector");

    await asOwner("update notes set content_text = $2 where id = $1", [
      noteId,
      text("alpha", "charlie"),
    ]);
    await search("sleep");
    const unread = (await passages()).filter((passage) => passage.unread);
    expect(unread).toHaveLength(1);
    expect(unread[0].input).toContain("charlie");
  });

  it("finds sources and links that exist only inside the note", async () => {
    const id = await addNote(db, owner, { title: "Watch later" });
    const content = {
      type: "doc",
      content: [
        {
          type: "sourceBlock",
          attrs: { url: "https://example.com/a", title: "Rhonda Patrick on saunas" },
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "here",
              marks: [{ type: "link", attrs: { href: "https://www.nature.com/sauna" } }],
            },
          ],
        },
      ],
    };
    await asOwner("update notes set content = $2 where id = $1", [id, content]);
    expect(await search("rhonda")).toEqual([id]);
    expect(await search("nature.com")).toEqual([id]);
  });

  it("limits a search to a folder and the folders inside it", async () => {
    const { rows } = await asOwner(
      "insert into folders (name, user_id) values ('Audio', $1) returning id",
      [owner]
    );
    const parent = (rows[0] as { id: string }).id;
    const inside = await addNote(db, owner, { title: "Tides", folder: "Shows" });
    await addNote(db, owner, { title: "Tides again" });
    await asOwner("update folders set parent_id = $1 where name = 'Shows'", [parent]);
    expect(await search("tides", owner, parent)).toEqual([inside]);
    expect(await search("tides")).toHaveLength(2);
  });

  it("copes with odd input", async () => {
    for (const query of ["", "  ", "'", "a & b | !c:*", "\\", "%_%", "((", "the", "🎧", "x".repeat(5000)]) {
      await expect(search(query)).resolves.toBeInstanceOf(Array);
    }
  });

  it("keeps each person's index private", async () => {
    const stranger = await createUser(db);
    expect(await search("sleep", stranger)).toEqual([]);
    for (const table of ["note_search_index", "note_passages"]) {
      const seen = await asUser(db, stranger, (tx) => tx.query(`select * from ${table}`));
      expect(seen.rows).toEqual([]);
    }
    await expect(
      asUser(db, stranger, (tx) =>
        tx.query(
          "insert into note_passages (note_id, user_id, position, content, input) values ($1, $2, 9, 'x', 'x')",
          [noteId, stranger]
        )
      )
    ).rejects.toThrow(/row-level security/);
    await asUser(db, stranger, (tx) =>
      tx.query("select save_passage_meanings($1)", [
        JSON.stringify([{ id: crypto.randomUUID(), embedding: Array(384).fill(1) }]),
      ])
    );
  });
});
