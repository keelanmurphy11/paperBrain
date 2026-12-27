import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addNote, asUser, createDatabase, createUser } from "../support/database";

describe("podcast jobs", () => {
  let db: PGlite;
  let owner: string;
  let stranger: string;

  beforeEach(async () => {
    db = await createDatabase();
    owner = await createUser(db);
    stranger = await createUser(db);
    await addNote(db, owner, { title: "First", tags: ["Strength"] });
    await addNote(db, stranger, { title: "Later" });
  });
  afterEach(() => db.close());

  const addJob = (user: string, folderId: string | null = null) =>
    asUser(db, user, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        "insert into podcast_jobs (episode, folder_id) values ('{}', $1) returning id",
        [folderId]
      );
      return rows[0].id;
    });

  let sources = 0;
  const saveNote = (user: string, jobId: string) =>
    asUser(db, user, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `select save_podcast_note($1, 'Build Strength', '{"type":"doc"}', 'Ten sets', $2, $3) as id`,
        [
          jobId,
          JSON.stringify({
            id: `6f1c1f0e-0000-4000-8000-${String(++sources).padStart(12, "0")}`,
            url: "https://example.com/e",
            title: "Strength Lab: Build Strength",
            show_name: "Strength Lab",
            episode_title: "Build Strength",
            guests: ["Andy Galpin"],
            published_on: "2026-01-05",
          }),
          ["strength", "sleep", " "],
        ]
      );
      return rows[0].id;
    });

  it("lets only the owner start one", async () => {
    await addJob(owner);
    await expect(addJob(stranger)).rejects.toThrow(/row-level security/);
  });

  it("hides jobs from everyone else", async () => {
    const id = await addJob(owner);
    const { rows } = await asUser(db, stranger, (tx) => tx.query("select * from podcast_jobs"));
    expect(rows).toEqual([]);
    await expect(saveNote(stranger, id)).rejects.toThrow(/not found/);
  });

  it("saves the note with its source and tags, reusing tags that exist", async () => {
    const jobId = await addJob(owner);
    const noteId = await saveNote(owner, jobId);
    const { rows } = await db.query(
      `select n.title, f.is_inbox, s.show_name, s.guests, s.published_on::text, s.source_type,
         (select array_agg(t.name order by t.name) from note_tags nt join tags t on t.id = nt.tag_id
           where nt.note_id = n.id) as tags,
         (select status from podcast_jobs where note_id = n.id) as job
       from notes n join folders f on f.id = n.folder_id join sources s on s.note_id = n.id
       where n.id = $1`,
      [noteId]
    );
    expect(rows).toEqual([
      {
        title: "Build Strength",
        is_inbox: true,
        show_name: "Strength Lab",
        guests: ["Andy Galpin"],
        published_on: "2026-01-05",
        source_type: "podcast",
        tags: ["sleep", "Strength"].sort(),
        job: "done",
      },
    ]);
  });

  it("saves one note however often it is asked", async () => {
    const jobId = await addJob(owner);
    expect(await saveNote(owner, jobId)).toBe(await saveNote(owner, jobId));
  });

  it("uses the chosen folder, and the Inbox once that is deleted", async () => {
    const folder = await asUser(db, owner, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        "insert into folders (name, user_id) values ('Gym', $1) returning id",
        [owner]
      );
      return rows[0].id;
    });
    const folderOf = async (noteId: string) =>
      (
        await db.query<{ name: string }>(
          "select f.name from notes n join folders f on f.id = n.folder_id where n.id = $1",
          [noteId]
        )
      ).rows[0].name;
    expect(await folderOf(await saveNote(owner, await addJob(owner, folder)))).toBe("Gym");
    const waiting = await addJob(owner, folder);
    await db.query("update notes set folder_id = (select id from folders where is_inbox and user_id = $1) where user_id = $1", [owner]);
    await db.query("delete from folders where id = $1", [folder]);
    expect(await folderOf(await saveNote(owner, waiting))).toBe("Inbox");
  });
});
