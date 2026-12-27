/**
 * Re-reads every sample note and search with the real model and rewrites
 * meanings.json. Run after changing corpus.ts, queries.ts, the passage format
 * in the migrations, or the model code. The README says how to start the model.
 *
 *   MODEL_URL=http://localhost:9000/model node tests/search/update-meanings.ts
 */
import { asUser, createDatabase, createUser } from "../support/database.ts";
import { E2E_PASSAGES, E2E_QUERIES } from "../../e2e/config.ts";
import { addSampleNotes } from "./library.ts";
import { saveMeanings } from "./meanings.ts";
import { KNOWN_MISSES, QUERIES } from "./queries.ts";

async function read(kind: "query" | "passage", texts: string[]) {
  const unique = [...new Set(texts)];
  const response = await fetch(process.env.MODEL_URL!, {
    method: "POST",
    body: JSON.stringify({ kind, texts: unique }),
  });
  if (!response.ok) throw new Error(await response.text());
  const meanings: number[][] = await response.json();
  return new Map(unique.map((text, i) => [text, meanings[i]]));
}

const db = await createDatabase();
const user = await createUser(db);
await addSampleNotes(db, user);
const passages = await asUser(db, user, async (tx) => {
  await tx.query("select sync_search_index()");
  return (await tx.query<{ input: string }>("select input from note_passages")).rows;
});
await db.close();

const queries = [...Object.values(QUERIES).flat(), ...KNOWN_MISSES].map(([query]) => query);
saveMeanings({
  query: await read("query", [...queries, ...E2E_QUERIES]),
  passage: await read("passage", [...passages.map((p) => p.input), ...E2E_PASSAGES]),
});
