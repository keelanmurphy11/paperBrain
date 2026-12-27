import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addNote,
  asUser,
  createDatabase,
  createUser,
  readBackupScript,
  readMigration,
} from "../support/database";

const MIGRATION = "20261227165652_source_details.sql";
const TABLES = ["folders", "notes", "sources", "tags", "note_tags", "note_links"];

/** Backup, then migration, against a database that already holds notes. */
describe("backup and source details migration", () => {
  let db: PGlite;
  let owner: string;
  let noteId: string;

  beforeEach(async () => {
    db = await createDatabase({ before: MIGRATION });
    owner = await createUser(db);
    noteId = await addNote(db, owner, {
      title: "Sleep",
      text: "Cool room",
      tags: ["health"],
      sources: [{ url: "https://example.com/y", title: "Matt Walker" }],
    });
    const other = await addNote(db, owner, { title: "Protein" });
    await db.query(
      "insert into note_links (source_note_id, target_note_id) values ($1, $2)",
      [noteId, other]
    );
  });
  afterEach(() => db.close());

  const snapshot = async (schema: string, columns = "*") => {
    const result: Record<string, unknown[]> = {};
    for (const table of TABLES) {
      const cols = table === "sources" ? "id, note_id, url, title, created_at" : columns;
      const { rows } = await db.query(
        `select ${cols} from ${schema}.${table} t order by t::text`
      );
      result[table] = rows;
    }
    return result;
  };

  it("copies every table exactly and reports matching counts", async () => {
    const results = await db.exec(readBackupScript());
    const counts = results.at(-1)!.rows as {
      table_name: string;
      live: number;
      copied: number;
    }[];
    expect(counts.map((row) => row.table_name)).toEqual(TABLES);
    for (const row of counts) expect(row.copied).toBe(row.live);
    expect(await snapshot("backup_before_improvements")).toEqual(
      await snapshot("public")
    );
  });

  it("refuses to overwrite an earlier backup", async () => {
    await db.exec(readBackupScript());
    await expect(db.exec(readBackupScript())).rejects.toThrow(/already exists/);
  });

  it("keeps the backup out of the app's reach", async () => {
    await db.exec(readBackupScript());
    await expect(
      asUser(db, owner, (tx) =>
        tx.query("select * from backup_before_improvements.notes")
      )
    ).rejects.toThrow(/permission denied/);
  });

  it("changes no existing note, even when run twice", async () => {
    const before = await snapshot("public");
    await db.exec(readMigration(MIGRATION));
    await db.exec(readMigration(MIGRATION));
    expect(await snapshot("public")).toEqual(before);
  });

  it("stores podcast details and still accepts a plain source", async () => {
    await db.exec(readMigration(MIGRATION));
    await asUser(db, owner, async (tx) => {
      await tx.query("insert into sources (note_id, url) values ($1, 'https://a.com')", [
        noteId,
      ]);
      const { rows } = await tx.query(
        `insert into sources
           (note_id, url, source_type, show_name, episode_title, guests, published_on)
         values ($1, 'https://b.com', 'podcast', 'Huberman Lab', 'Build Strength',
           array['Andy Galpin'], '2026-01-05')
         returning source_type, show_name, episode_title, guests, published_on::text`,
        [noteId]
      );
      expect(rows).toEqual([
        {
          source_type: "podcast",
          show_name: "Huberman Lab",
          episode_title: "Build Strength",
          guests: ["Andy Galpin"],
          published_on: "2026-01-05",
        },
      ]);
    });
    await expect(
      db.query(
        "insert into sources (note_id, url, source_type) values ($1, 'https://c.com', 'tape')",
        [noteId]
      )
    ).rejects.toThrow(/sources_source_type_check/);
  });
});
