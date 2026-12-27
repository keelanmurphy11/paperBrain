/** Lets tests/search/update-meanings.ts use the real model. Never deployed. */
import { readMeaning } from "../../../supabase/functions/search-meaning/model.ts";

declare const Deno: {
  serve(handler: (request: Request) => Promise<Response>): void;
};

Deno.serve(async (request) => {
  const { kind, texts } = await request.json();
  const meanings: number[][] = [];
  for (const text of texts) meanings.push(await readMeaning(kind, text));
  return Response.json(meanings);
});
