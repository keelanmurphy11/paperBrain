# Search tests

`tests/db/find-notes.test.ts` runs every search in `queries.ts` against the made-up notes in `corpus.ts`. When a real search disappoints, add it here first: a note like the real one, then the search with the notes it should and may find.

`meanings.json` holds what the real model made of each text, so the tests need neither the model nor the internet. After changing the notes, the searches, how passages are written (in the migrations) or `supabase/functions/search-meaning/model.ts`, record it again:

1. Start the model. It is part of [Supabase's function runtime](https://github.com/supabase/edge-runtime), so serve `tests/search/model` with that runtime. Image `supabase/edge-runtime:v1.58.6` includes the model files.
2. Run `MODEL_URL=<address of that function> node tests/search/update-meanings.ts`.

Similarity limits live in `find_notes`. They were chosen on these searches, so check them again if the model or `average.ts` changes.
