# paperBrain

A personal notes app for capturing research, linking ideas with `[[wiki links]]`, tagging, and finding everything fast via full-text search.

## Stack

- **Next.js 16** (App Router) + TypeScript + Tailwind
- **Supabase** (Auth, Postgres, RLS)
- **TipTap** editor
- **TanStack Query** + Zustand
- **PWA** (installable on iPhone / desktop)

## Prerequisites

- Node.js 22
- A [Supabase](https://supabase.com) project
- (Optional) [Supabase CLI](https://supabase.com/docs/guides/cli) for applying migrations

## Environment variables

Copy the example file and fill in values from your Supabase project (**Settings → API**):

```bash
cp .env.example .env.local
```

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Anon / public API key |
| `GEMINI_API_KEY` | For podcasts | Free key from [Google AI Studio](https://aistudio.google.com/apikey). Server only: never prefix it with `NEXT_PUBLIC_` |
| `YOUTUBE_API_KEY` | No | YouTube Data API key. Lets podcasts be found on YouTube by name when Apple's directory doesn't have them |
| `SUPABASE_ACCESS_TOKEN` | No | Personal access token for CLI (`supabase db push`) |

## Database setup

Migrations live in `supabase/migrations/`:

1. `20260719120000_initial_schema.sql` — notes, sources, tags, note_links, RLS
2. `20260719140000_search_notes.sql` — `search_notes` RPC for ranked search
3. `20260719160000_folders.sql` — folders (Inbox + one-level nesting), `notes.folder_id`
4. `20260719170000_search_notes_folders.sql` — search results include folder path + optional folder filter
5. `20260719180000_note_images_storage.sql` — `note-images` Storage bucket + owner-scoped RLS
6. `20260719190000_note_template_type.sql` — added `notes.template_type` (later removed)
7. `20260719200000_drop_note_template_type.sql` — drops `notes.template_type`
8. `20261227165652_source_details.sql` — show, episode, guests, date and type on `sources`
9. `20261227170602_note_list_fields.sql` — short preview and first image of a note, for the note list
10. `20261227171151_podcast_jobs.sql` — podcast jobs, and the function that saves a finished podcast note
11. `20261227171305_smart_search.sql` — `find_notes`, the search index and passage tables
12. `20261227172657_search_possible.sql` — `find_notes` also offers notes that use another word for the subject
13. `20261227181223_note_review.sql` — reviewed AI notes, what a note said before Simplify, and the review list

On a database that already holds notes, run `supabase/backup/before_improvements.sql` once before migration 8. It copies every notes table into a separate schema and prints the live and copied counts, which must match.

On the live project the backup and migrations 8 to 13 were applied on 2026-12-27. Migration 7 has not been applied there, so `notes.template_type` still exists. Check `npx supabase db push --dry-run` before pushing, because a push may drop that column.

Rules for new migrations: only add things, apply them before merging code that needs them, and keep search indexes and job progress in their own tables, because any update to a `notes` row changes its "last edited" time.

### Search function

Search by meaning uses a Supabase Edge Function and the small model built into Supabase, so notes never leave the project. Deploy it once, and again after changing it:

```bash
npx supabase functions deploy search-meaning
```

Without it, search still matches words, names and typos.

### Option A — Supabase CLI (recommended)

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

### Option B — SQL Editor

In the Supabase dashboard, open **SQL Editor** and run each migration file in order (oldest first).

After migrations, create an Auth user (Email/Password) under **Authentication → Users** so you can sign in.

## Run locally

```bash
npm install
npm run icons   # regenerate PWA icons from public/icon.svg (optional)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), sign in, and start writing.

### Useful scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm start` | Serve production build |
| `npm run icons` | Generate PWA PNGs from `public/icon.svg` |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript |
| `npm test` | Unit tests, plus database tests that run the real migrations |
| `npm run e2e` | Browser tests at laptop and iPhone size |

## Tests

Tests never touch the live database. `tests/support/database.ts` starts an in-memory Postgres (PGlite) with every migration applied and has helpers for adding notes as a signed-in user. `pg_trgm`, `unaccent` and `vector` are available to `create extension`. PGlite can be a newer Postgres than the live project (17), so avoid SQL that needs a version after 17.

The browser tests build the app and run it against `e2e/backend.ts`, a local stand-in for Supabase. They need the [PostgREST](https://github.com/PostgREST/postgrest/releases) binary on `PATH` or in `POSTGREST_BIN`, and `npx playwright install chromium` once. Image upload is not covered.

Search has its own set of sample notes and searches; see [tests/search/README.md](tests/search/README.md).

Both suites run on every pull request.

Gemini, Apple Podcasts and Spotify are played by `e2e/fake-web.mjs`, which is loaded into the app's server only during browser tests. No test uses a real key.

## Podcast notes

**Add podcast** turns an episode into a note:

1. `src/lib/podcast/find.ts` works out which episode a link, name or number means. If there is any doubt, the app asks. Apple often refuses servers, so the browser asks Apple when that happens (`withAppleRelay`).
2. A row in `podcast_jobs` records the request. `src/lib/podcast/run-job.ts` works through it in small saved steps, so it survives Vercel's 5 minute limit and the app being closed.
3. Gemini hears the episode from the show's public feed, YouTube or an upload. Long episodes are done in 45 minute parts and combined. The next way in is tried when one fails.
4. `save_podcast_note` saves the note, source and tags together.

When the free daily allowance runs out, the job waits and carries on the next time the app is open after Google's reset. Only the owner of the oldest note can use it. Another AI can be added by implementing `Ai` in `src/lib/ai/types.ts`.

## Review and Simplify

- **To review** lists notes the AI wrote or added to since you last marked them reviewed. A note counts when it has a source with a `source_type`, which only the AI sets.
- **Simplify** (on any note) asks Gemini for a shorter version and shows it beside the original. Nothing is sent until you press the button in that window, and nothing changes until you choose it. Only the words are sent: not images, sources or link addresses. The original is stored in `note_simplifications` before the note changes, so **Undo** also works later and on another device.
- Simplify only uses the backup model, so it never spends the main model's daily requests that podcasts need, and asks Google not to store the request.

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `⌘K` / `Ctrl+K` | Open / close search |
| `⌘N` / `Ctrl+N` | New note |
| `Escape` | Close search / dismiss dialogs |
| `[[` in the editor | Insert a wiki-link to another note |

## Deploy to Vercel

1. Push this repo to GitHub.
2. Import the project in [Vercel](https://vercel.com).
3. Add the same env vars as `.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
4. Deploy.

Ensure Supabase Auth **Site URL** and **Redirect URLs** include your Vercel domain (e.g. `https://your-app.vercel.app`).

For PWA installability, use HTTPS (Vercel provides this). After deploy, Chrome should show an install icon; on iPhone Safari use **Share → Add to Home Screen**.

## Project structure (high level)

```
src/
  app/                 # routes, layout, offline page, manifest
  components/
    editor/            # TipTap note editor, tags, sources, backlinks
    layout/            # shell, sidebar, note list, settings/export
    search/            # Cmd+K palette
    pwa/               # service worker registration
  hooks/               # React Query hooks
  lib/                 # Supabase clients, APIs
  store/               # UI + toast state
tests/                 # unit and database tests
e2e/                   # browser tests and their local backend
supabase/migrations/   # Postgres schema + search RPC
supabase/backup/       # one-off copy of the notes tables
public/                # icons, service worker
```

## Saving and offline

`src/lib/note-saver.ts` saves notes in the background:

- Every edit is stored in the browser (IndexedDB) first and stays there until the database has it. Failed saves are retried, also after the app is closed and opened again.
- A save only replaces the version it was based on. If another device changed the note in the meantime, that version is kept as a separate note and the editor says so.
- An open note looks for changes from other devices every 30 seconds and when the app comes back into view.

The service worker only caches the app shell. Opening the app without a connection, and creating notes offline, are out of scope for now.
