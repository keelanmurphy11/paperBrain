import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createDatabase, createUser } from "../support/database";

describe("arranging notes and folders", () => {
  let db: PGlite;
  let owner: string;
  let stranger: string;
  let ids: Record<string, string>;

  const run = async (user: string, sql: string, values: unknown[] = []) =>
    (await asUser(db, user, (tx) => tx.query<Record<string, unknown>>(sql, values))).rows;
  const arrange = (user: string, parent: string | null, names: string[]) =>
    run(user, "select arrange_folders($1, $2)", [parent, names.map((name) => ids[name])]);
  const inside = async (parent: string | null) =>
    (
      await run(
        owner,
        "select name from folders where parent_id is not distinct from $1 order by position, name",
        [parent]
      )
    ).map((row) => row.name);

  beforeEach(async () => {
    db = await createDatabase();
    owner = await createUser(db);
    stranger = await createUser(db);
    ids = {};
    for (const [index, name] of ["Gym", "Food", "Work"].entries()) {
      const [row] = await run(
        owner,
        "insert into folders (name, user_id, position) values ($1, $2, $3) returning id",
        [name, owner, index + 1]
      );
      ids[name] = row.id as string;
    }
  });
  afterEach(() => db.close());

  it("reorders, nests and brings back folders, with Inbox always first", async () => {
    await arrange(owner, null, ["Work", "Gym", "Food"]);
    expect(await inside(null)).toEqual(["Inbox", "Work", "Gym", "Food"]);

    await arrange(owner, ids.Gym, ["Work", "Food"]);
    expect(await inside(null)).toEqual(["Inbox", "Gym"]);
    expect(await inside(ids.Gym)).toEqual(["Work", "Food"]);

    await arrange(owner, null, ["Food", "Gym"]);
    expect(await inside(null)).toEqual(["Inbox", "Food", "Gym"]);
  });

  it("refuses a second level of nesting and changes nothing", async () => {
    await arrange(owner, ids.Gym, ["Food"]);
    await expect(arrange(owner, ids.Food, ["Work"])).rejects.toThrow(/one level/);
    await expect(arrange(owner, ids.Work, ["Gym"])).rejects.toThrow(/subfolders/);
    expect(await inside(null)).toEqual(["Inbox", "Gym", "Work"]);
  });

  it("never touches someone else's folders", async () => {
    await arrange(stranger, null, ["Work", "Food", "Gym"]);
    expect(await inside(null)).toEqual(["Inbox", "Gym", "Food", "Work"]);
  });

  it("keeps each person's order of notes to themselves", async () => {
    const save = (user: string, note: string) =>
      run(
        user,
        `insert into note_orders (list, note_ids) values ('all', array[$1::uuid])
         on conflict (user_id, list) do update set note_ids = excluded.note_ids`,
        [note]
      );
    await save(owner, ids.Gym);
    await save(owner, ids.Food);
    expect(await run(stranger, "select * from note_orders")).toEqual([]);
    await save(stranger, ids.Work);
    expect(await run(owner, "select note_ids from note_orders")).toEqual([
      { note_ids: [ids.Food] },
    ]);
    await expect(
      run(stranger, "insert into note_orders (user_id, list) values ($1, 'x')", [owner])
    ).rejects.toThrow(/row-level security/);
  });
});
