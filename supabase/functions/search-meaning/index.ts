/**
 * Reads meaning for search, with the small model built into Supabase.
 *
 * { "query": "building muscle" } returns { embedding } for that search.
 * { "read": true } reads a few new or changed passages of the caller's notes
 * and returns { read, more }. Call it again while `more` is true.
 *
 * Runs as the signed-in user, so row level security applies throughout.
 * Deploy with verify_jwt off: the caller is checked here, against Auth.
 */
import { readMeaning } from "./model.ts";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

const URL_BASE = Deno.env.get("SUPABASE_URL")!;
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const MAX_QUERY_LENGTH = 500;
// Functions get about 2 seconds of processor time, so read a little per call.
const BATCH_SIZE = 6;
const TIME_BUDGET_MS = 1000;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};
const json = (status: number, body: object) =>
  Response.json(body, { status, headers: CORS });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const authorization = request.headers.get("Authorization") ?? "";
  const headers = {
    Authorization: authorization,
    apikey: PUBLIC_KEY,
    "Content-Type": "application/json",
  };
  const rpc = async (name: string, args: object) => {
    const response = await fetch(`${URL_BASE}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers,
      body: JSON.stringify(args),
    });
    if (!response.ok) {
      throw new Error(`${name}: ${response.status} ${await response.text()}`);
    }
    return response;
  };

  try {
    const user = await fetch(`${URL_BASE}/auth/v1/user`, { headers });
    await user.body?.cancel();
    if (!user.ok) return json(401, { error: "Not signed in" });

    const body = await request.json().catch(() => ({}));

    if (typeof body.query === "string" && body.query.trim()) {
      const query = body.query.trim().slice(0, MAX_QUERY_LENGTH);
      return json(200, { embedding: await readMeaning("query", query) });
    }

    if (body.read === true) {
      const started = Date.now();
      const passages: { id: string; input: string }[] = await (
        await rpc("passages_to_read", { batch_size: BATCH_SIZE + 1 })
      ).json();
      const readings: { id: string; embedding: number[] }[] = [];
      for (const { id, input } of passages.slice(0, BATCH_SIZE)) {
        readings.push({ id, embedding: await readMeaning("passage", input) });
        if (Date.now() - started > TIME_BUDGET_MS) break;
      }
      if (readings.length > 0) await rpc("save_passage_meanings", { readings });
      return json(200, {
        read: readings.length,
        more: passages.length > readings.length,
      });
    }

    return json(400, { error: "Send a query, or read: true" });
  } catch (error) {
    // The message can hold database details, so it stays in the logs.
    console.error(error);
    return json(500, { error: "Could not read meaning" });
  }
});
