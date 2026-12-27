import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addNote, asUser, createDatabase, createUser } from "../support/database";

describe("note review", () => {
  let db: PGlite;
  let owner: string;
  let stranger: string;
  let podcast: string;

  beforeEach(async () => {
    db = await createDatabase();
    owner = await createUser(db);
    stranger = await createUser(db);
    podcast = await addNote(db, owner, {
      title: "Episode",
      sources: [
        { url: "https://e.com/1", show: "Strength Lab", type: "podcast" },
        { url: "https://e.com/2", show: "Other", type: "podcast" },
      ],
    });
    await addNote(db, owner, { title: "Own note", sources: [{ url: "https://e.com/3" }] });
  });
  afterEach(() => db.close());

  const run = async (user: string, sql: string, values: unknown[] = []) =>
    (await asUser(db, user, (tx) => tx.query<Record<string, unknown>>(sql, values))).rows;
  const toReview = (user: string) => run(user, "select note_id, show_name from notes_to_review");

  it("lists each AI note once until it is reviewed, and again when more is added", async () => {
    expect(await toReview(owner)).toEqual([{ note_id: podcast, show_name: "Strength Lab" }]);
    await run(owner, "insert into note_reviews (note_id) values ($1)", [podcast]);
    expect(await toReview(owner)).toEqual([]);
    await run(owner, "delete from note_reviews where note_id = $1", [podcast]);
    expect(await toReview(owner)).toHaveLength(1);
    await run(owner, "insert into note_reviews (note_id) values ($1)", [podcast]);
    await run(owner, "insert into sources (note_id, url, source_type) values ($1, 'https://e.com/v', 'video')", [podcast]);
    expect(await toReview(owner)).toEqual([{ note_id: podcast, show_name: null }]);
  });

  it("leaves the note's last edited time alone", async () => {
    const edited = "select updated_at from notes where id = $1";
    const before = await run(owner, edited, [podcast]);
    await run(owner, "insert into note_reviews (note_id) values ($1)", [podcast]);
    await run(owner, "insert into note_simplifications (note_id, before, after) values ($1, '{}', '{}')", [podcast]);
    expect(await run(owner, edited, [podcast])).toEqual(before);
  });

  it("keeps everything from other people", async () => {
    await run(owner, "insert into note_simplifications (note_id, before, after) values ($1, '{}', '{}')", [podcast]);
    expect(await toReview(stranger)).toEqual([]);
    expect(await run(stranger, "select * from note_simplifications")).toEqual([]);
    await expect(
      run(stranger, "insert into note_reviews (note_id) values ($1)", [podcast])
    ).rejects.toThrow(/row-level security/);
    await expect(
      run(stranger, "insert into note_simplifications (note_id, before, after) values ($1, '{}', '{}')", [podcast])
    ).rejects.toThrow(/row-level security/);
  });
});
