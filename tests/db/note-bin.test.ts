import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addNote, asUser, createDatabase, createUser } from "../support/database";

describe("the bin", () => {
  let db: PGlite;
  let owner: string;
  let stranger: string;
  let creatine: string;
  let sleep: string;

  beforeEach(async () => {
    db = await createDatabase();
    owner = await createUser(db);
    stranger = await createUser(db);
    creatine = await addNote(db, owner, {
      title: "Creatine",
      text: "Five grams a day",
      folder: "Supplements",
      tags: ["muscle"],
      sources: [{ url: "https://e.com/1", show: "Strength Lab", type: "podcast" }],
    });
    sleep = await addNote(db, owner, { title: "Sleep" });
  });
  afterEach(() => db.close());

  const run = async (user: string, sql: string, values: unknown[] = []) =>
    (await asUser(db, user, (tx) => tx.query<Record<string, unknown>>(sql, values))).rows;
  const titles = async (user = owner) =>
    (await run(user, "select title from notes order by title")).map((row) => row.title);
  const binned = async (user = owner) =>
    (await run(user, "select title from binned_notes()")).map((row) => row.title);
  const bin = (id: string, user = owner) =>
    run(user, "select move_to_bin(note_ids => $1)", [[id]]);
  const search = async () =>
    (await run(owner, "select title from find_notes('creatine')")).map((row) => row.title);
  const age = (days: number) =>
    db.query("update note_bin set deleted_at = now() - make_interval(days => $1)", [days]);

  it("hides a note everywhere and puts it back exactly as it was", async () => {
    const whole = "select n.*, (select count(*) from sources), (select count(*) from note_tags) from notes n where id = $1";
    const before = await run(owner, whole, [creatine]);
    expect(await search()).toEqual(["Creatine"]);

    await bin(creatine);
    expect(await titles()).toEqual(["Sleep"]);
    expect(await search()).toEqual([]);
    expect(await run(owner, "select * from notes_to_review")).toEqual([]);
    expect(await run(owner, "select * from sources")).toEqual([]);
    expect(await run(owner, "update notes set title = 'x' where id = $1 returning id", [creatine])).toEqual([]);
    expect(await run(owner, "select title, preview from binned_notes()")).toEqual([
      { title: "Creatine", preview: "Five grams a day" },
    ]);

    const restored = await run(owner, "select id from restore_from_bin($1)", [creatine]);
    expect(restored).toEqual([{ id: creatine }]);
    expect(await run(owner, whole, [creatine])).toEqual(before);
    expect(await search()).toEqual(["Creatine"]);
    expect(await binned()).toEqual([]);
    expect(await run(owner, "select id from restore_from_bin($1)", [creatine])).toEqual([]);
  });

  it("bins a whole folder, and restores into the Inbox once the folder is gone", async () => {
    const [{ id: folder }] = await run(owner, "select id from folders where name = 'Supplements'");
    await run(owner, "select move_to_bin(folder_ids => $1)", [[folder]]);
    expect(await titles()).toEqual(["Sleep"]);
    await run(owner, "delete from folders where id = $1", [folder]);
    await run(owner, "select restore_from_bin($1)", [creatine]);
    expect(
      await run(owner, "select f.name from notes n join folders f on f.id = n.folder_id where n.id = $1", [creatine])
    ).toEqual([{ name: "Inbox" }]);
  });

  it("clears notes after 30 days and leaves the rest", async () => {
    await bin(creatine);
    await age(29);
    await run(owner, "select clear_old_bin()");
    expect(await binned()).toEqual(["Creatine"]);
    await age(30);
    expect(await binned()).toEqual([]);
    await run(owner, "select clear_old_bin()");
    expect((await db.query("select title from notes")).rows).toEqual([{ title: "Sleep" }]);
  });

  it("deletes for good only what is in the bin", async () => {
    await bin(creatine);
    await run(owner, "select delete_from_bin($1)", [[creatine, sleep]]);
    expect(await binned()).toEqual([]);
    expect((await db.query("select title from notes")).rows).toEqual([{ title: "Sleep" }]);
  });

  it("keeps everyone out of each other's notes and bin", async () => {
    await bin(sleep, stranger);
    expect(await titles()).toEqual(["Creatine", "Sleep"]);
    await bin(sleep);
    await age(40);
    expect(await run(stranger, "select id from restore_from_bin($1)", [sleep])).toEqual([]);
    await run(stranger, "select delete_from_bin($1)", [[sleep]]);
    await run(stranger, "select clear_old_bin()");
    expect((await db.query("select 1 from notes")).rows).toHaveLength(2);
    expect(await run(stranger, "select * from note_bin")).toEqual([]);
    await expect(run(owner, "delete from note_bin")).rejects.toThrow(/permission denied/);
  });
});
