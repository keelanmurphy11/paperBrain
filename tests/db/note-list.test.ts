import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  addNote,
  asUser,
  createDatabase,
  createUser,
  readMigration,
} from "../support/database";

const MIGRATION = "20261227170602_note_list_fields.sql";
let db: PGlite;
let owner: string;

beforeAll(async () => {
  db = await createDatabase();
  owner = await createUser(db);
});
afterAll(() => db.close());

async function listFields(content: unknown, text = "") {
  const id = await addNote(db, owner, { title: "Note", text });
  return asUser(db, owner, async (tx) => {
    await tx.query("update notes set content = $1 where id = $2", [content, id]);
    const { rows } = await tx.query<{ preview: string; thumbnail: string | null }>(
      "select note_preview(n) as preview, note_thumbnail(n) as thumbnail from notes n where id = $1",
      [id]
    );
    return rows[0];
  });
}

const image = (src: string) => ({ type: "image", attrs: { src } });

it("previews only the start of a long note", async () => {
  const { preview } = await listFields({ type: "doc" }, `\n  Start ${"x".repeat(5000)}`);
  expect(preview.startsWith("Start x")).toBe(true);
  expect(preview).toHaveLength(300);
});

it("finds the first image that finished uploading", async () => {
  const { thumbnail } = await listFields({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Hi" }] },
      image("blob:abc"),
      { type: "blockquote", content: [image("https://example.com/1.png")] },
      image("https://example.com/2.png"),
    ],
  });
  expect(thumbnail).toBe("https://example.com/1.png");
});

it("copes with notes that have no image or no content", async () => {
  expect((await listFields({ type: "doc", content: [] })).thumbnail).toBeNull();
  expect((await listFields({})).thumbnail).toBeNull();
});

it("can run twice", async () => {
  await expect(db.exec(readMigration(MIGRATION))).resolves.toBeDefined();
});
