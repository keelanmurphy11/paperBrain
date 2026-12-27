import type { PGlite } from "@electric-sql/pglite";
import { addNote, asUser } from "../support/database.ts";
import { NOTES, type NoteKey, type SampleNote } from "./corpus.ts";
import { savedMeaning } from "./meanings.ts";

/** Add every sample note. Returns the note key for each new id. */
export async function addSampleNotes(
  db: PGlite,
  userId: string,
  { bare = false } = {}
): Promise<Map<string, NoteKey>> {
  const keys = new Map<string, NoteKey>();
  for (const [key, note] of Object.entries(NOTES) as [NoteKey, SampleNote][]) {
    const id = await addNote(db, userId, {
      title: note.title,
      text: note.text,
      folder: note.folder,
      tags: bare ? [] : note.tags,
      sources: bare || !note.source ? [] : [note.source],
    });
    keys.set(id, key);
  }
  return keys;
}

/** Do the search-meaning function's job from the recorded meanings. */
export async function readSavedPassages(db: PGlite, userId: string) {
  await asUser(db, userId, async (tx) => {
    for (;;) {
      const { rows } = await tx.query<{ id: string; input: string }>(
        "select * from passages_to_read(50)"
      );
      if (rows.length === 0) return;
      const readings = rows.map(({ id, input }) => {
        const embedding = savedMeaning("passage", input);
        if (!embedding) {
          throw new Error(`Run tests/search/update-meanings.ts: no meaning for "${input}"`);
        }
        return { id, embedding };
      });
      await tx.query("select save_passage_meanings($1)", [JSON.stringify(readings)]);
    }
  });
}

export type Found = { key: NoteKey; possible: boolean; via: string[]; snippet: string };

export async function findNotes(
  db: PGlite,
  userId: string,
  keys: Map<string, NoteKey>,
  query: string,
  { meaning = true } = {}
): Promise<Found[]> {
  const embedding = meaning ? savedMeaning("query", query) : null;
  if (embedding === undefined) {
    throw new Error(`Run tests/search/update-meanings.ts: no meaning for "${query}"`);
  }
  return asUser(db, userId, async (tx) => {
    const { rows } = await tx.query<{
      note_id: string;
      matched_via: string[];
      snippet: string;
    }>("select note_id, matched_via, snippet from find_notes($1, $2)", [query, embedding]);
    return rows.map((row) => ({
      key: keys.get(row.note_id)!,
      possible: row.matched_via.includes("possible"),
      via: row.matched_via,
      snippet: row.snippet,
    }));
  });
}
