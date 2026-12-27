import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { fuzzystrmatch } from "@electric-sql/pglite/contrib/fuzzystrmatch";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
import { vector } from "@electric-sql/pglite-pgvector";

const root = path.resolve(import.meta.dirname, "../..");
const migrationsDir = path.join(root, "supabase/migrations");

/** The parts of a Supabase project that the migrations rely on. */
const SUPABASE_BASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create schema extensions;
  grant usage on schema extensions to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
  $$;

  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id), name text
  );
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
  $$;

  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public
    grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public
    grant all on functions to anon, authenticated, service_role;
  set search_path = "$user", public, extensions;
`;

export function migrationFiles(): string[] {
  return readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();
}

export function readMigration(file: string): string {
  return readFileSync(path.join(migrationsDir, file), "utf8");
}

export function readBackupScript(): string {
  return readFileSync(
    path.join(root, "supabase/backup/before_improvements.sql"),
    "utf8"
  );
}

/**
 * In-memory Postgres with the real migrations applied, oldest first.
 * Pass `before` to stop just before that migration file.
 */
export async function createDatabase(
  options: { before?: string } = {}
): Promise<PGlite> {
  const db = new PGlite({ extensions: { fuzzystrmatch, pg_trgm, unaccent, vector } });
  await db.exec(SUPABASE_BASE);
  for (const file of migrationFiles()) {
    if (options.before && file >= options.before) break;
    await db.exec(readMigration(file));
  }
  return db;
}

export async function createUser(
  db: PGlite,
  id: string = crypto.randomUUID()
): Promise<string> {
  await db.query("insert into auth.users (id, email) values ($1, $2)", [
    id,
    `${id}@example.com`,
  ]);
  return id;
}

/** Run queries the way the app does: signed in as `userId`, with RLS applied. */
export async function asUser<T>(
  db: PGlite,
  userId: string,
  run: (tx: Pick<PGlite, "query">) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated" }),
    ]);
    await tx.exec("set local role authenticated");
    return run(tx as unknown as Pick<PGlite, "query">);
  }) as Promise<T>;
}

export type NoteFixture = {
  title: string;
  text?: string;
  tags?: string[];
  /** Created when missing. Defaults to the Inbox. */
  folder?: string;
  sources?: {
    url: string;
    title?: string;
    show?: string;
    episode?: string;
    guests?: string[];
    type?: string;
  }[];
};

/** Add a note with its tags and sources, signed in as the owner. */
export async function addNote(
  db: PGlite,
  userId: string,
  note: NoteFixture
): Promise<string> {
  return asUser(db, userId, async (tx) => {
    if (note.folder) {
      await tx.query(
        `insert into folders (name, user_id) select $1, $2
         where not exists (select 1 from folders where name = $1)`,
        [note.folder, userId]
      );
    }
    const { rows } = await tx.query<{ id: string }>(
      `insert into notes (title, content_text, user_id, folder_id)
       values ($1, $2, $3, (select id from folders where name = $4 or ($4 is null and is_inbox)))
       returning id`,
      [note.title, note.text ?? "", userId, note.folder ?? null]
    );
    const noteId = rows[0].id;
    for (const source of note.sources ?? []) {
      await tx.query(
        "insert into sources (note_id, url, title) values ($1, $2, $3)",
        [noteId, source.url, source.title ?? null]
      );
      if (source.show || source.episode || source.guests || source.type) {
        await tx.query(
          `update sources set show_name = $3, episode_title = $4, guests = $5, source_type = $6
           where note_id = $1 and url = $2`,
          [
            noteId,
            source.url,
            source.show ?? null,
            source.episode ?? null,
            source.guests ?? [],
            source.type ?? null,
          ]
        );
      }
    }
    for (const name of note.tags ?? []) {
      const tag = await tx.query<{ id: string }>(
        `insert into tags (name, user_id) values ($1, $2)
         on conflict (user_id, name) do update set name = excluded.name
         returning id`,
        [name, userId]
      );
      await tx.query("insert into note_tags (note_id, tag_id) values ($1, $2)", [
        noteId,
        tag.rows[0].id,
      ]);
    }
    return noteId;
  });
}
