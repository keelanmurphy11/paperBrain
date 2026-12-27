/**
 * A throwaway stand-in for Supabase, so browser tests never touch real notes:
 * in-memory Postgres with the real migrations, the real PostgREST in front of
 * it, and just enough of the auth API to sign one test user in. Search by
 * meaning uses recorded readings of the few texts the tests need.
 *
 * Needs the PostgREST binary on PATH or in POSTGREST_BIN. Storage is not covered.
 */
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { createDatabase, createUser } from "../tests/support/database.ts";
import { savedMeaning } from "../tests/search/meanings.ts";
import { BACKEND_PORT, TEST_USER } from "./config.ts";

const DB_PORT = BACKEND_PORT + 1;
const REST_PORT = BACKEND_PORT + 2;
const JWT_SECRET = "local-browser-tests-only-not-a-real-secret";

const db = await createDatabase();
const userId = await createUser(db, randomUUID());

const socket = new PGLiteSocketServer({ db, port: DB_PORT, maxConnections: 5 });
await socket.start();

const postgrest = spawn(process.env.POSTGREST_BIN ?? "postgrest", [], {
  stdio: ["ignore", "inherit", "inherit"],
  env: {
    ...process.env,
    PGRST_DB_URI: `postgres://postgres:postgres@127.0.0.1:${DB_PORT}/postgres?sslmode=disable`,
    PGRST_DB_SCHEMAS: "public",
    PGRST_DB_EXTRA_SEARCH_PATH: "public,extensions",
    PGRST_DB_ANON_ROLE: "anon",
    PGRST_DB_POOL: "1",
    PGRST_DB_CHANNEL_ENABLED: "false",
    PGRST_DB_PREPARED_STATEMENTS: "false",
    PGRST_JWT_SECRET: JWT_SECRET,
    PGRST_SERVER_HOST: "127.0.0.1",
    PGRST_SERVER_PORT: String(REST_PORT),
  },
});
postgrest.on("error", (error) => {
  console.error("Could not start PostgREST:", error.message);
  process.exit(1);
});
postgrest.on("exit", (code) => process.exit(code ?? 1));

const encode = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const sign = (body: string) =>
  createHmac("sha256", JWT_SECRET).update(body).digest("base64url");

const user = {
  id: userId,
  aud: "authenticated",
  role: "authenticated",
  email: TEST_USER.email,
  app_metadata: {},
  user_metadata: {},
  created_at: new Date().toISOString(),
};

function createSession() {
  const expiresIn = 3600;
  const expiresAt = Math.floor(Date.now() / 1000) + expiresIn;
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    sub: userId,
    role: "authenticated",
    aud: "authenticated",
    exp: expiresAt,
  })}`;
  return {
    access_token: `${body}.${sign(body)}`,
    token_type: "bearer",
    expires_in: expiresIn,
    expires_at: expiresAt,
    refresh_token: randomUUID(),
    user,
  };
}

function isSignedIn(request: IncomingMessage): boolean {
  const token = request.headers.authorization?.replace(/^Bearer /, "") ?? "";
  const [header, payload, signature] = token.split(".");
  return Boolean(signature) && sign(`${header}.${payload}`) === signature;
}

async function readJson(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString() || "{}");
}

/** Stands in for supabase/functions/search-meaning. */
async function readMeaning(request: IncomingMessage) {
  const body = await readJson(request);
  if (typeof body.query === "string") {
    return { embedding: savedMeaning("query", body.query) };
  }
  const rpc = async (name: string, args: object) =>
    fetch(`http://127.0.0.1:${REST_PORT}/rpc/${name}`, {
      method: "POST",
      headers: {
        authorization: request.headers.authorization!,
        "content-type": "application/json",
      },
      body: JSON.stringify(args),
    });
  const passages: { id: string; input: string }[] = await (
    await rpc("passages_to_read", { batch_size: 50 })
  ).json();
  const readings = passages.flatMap(({ id, input }) => {
    const embedding = savedMeaning("passage", input);
    return embedding ? [{ id, embedding }] : [];
  });
  await rpc("save_passage_meanings", { readings });
  return { read: readings.length, more: passages.length === 50 };
}

function forwardToRest(request: IncomingMessage, response: ServerResponse) {
  const headers = { ...request.headers };
  // The browser client sends the public key as a bearer token when signed out.
  if (!isSignedIn(request)) delete headers.authorization;
  const upstream = httpRequest(
    {
      host: "127.0.0.1",
      port: REST_PORT,
      method: request.method,
      path: request.url!.replace("/rest/v1", ""),
      headers,
    },
    (result) => {
      for (const [name, value] of Object.entries(result.headers)) {
        if (value && !name.startsWith("access-control-")) {
          response.setHeader(name, value);
        }
      }
      response.writeHead(result.statusCode ?? 502);
      result.pipe(response);
    }
  );
  upstream.on("error", () => response.writeHead(502).end());
  request.pipe(upstream);
}

const server = createServer(async (request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader(
    "Access-Control-Allow-Headers",
    request.headers["access-control-request-headers"] ?? "*"
  );
  response.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE");
  if (request.method === "OPTIONS") return response.writeHead(204).end();

  const json = (status: number, body: object) =>
    response
      .writeHead(status, { "Content-Type": "application/json" })
      .end(JSON.stringify(body));

  const { pathname, searchParams } = new URL(request.url!, "http://localhost");
  if (pathname === "/health") {
    // Ready once PostgREST has loaded the schema.
    const ready = await fetch(`http://127.0.0.1:${REST_PORT}/notes?limit=0`).then(
      (result) => result.ok,
      () => false
    );
    return json(ready ? 200 : 503, { ready });
  }
  if (pathname.startsWith("/rest/v1/")) return forwardToRest(request, response);
  if (pathname === "/functions/v1/search-meaning") {
    if (!isSignedIn(request)) return json(401, { error: "Not signed in" });
    const result = await readMeaning(request);
    // Texts without a recorded reading behave like an outage.
    return "embedding" in result && !result.embedding
      ? json(500, { error: "Could not read meaning" })
      : json(200, result);
  }
  if (pathname === "/auth/v1/user") {
    return isSignedIn(request)
      ? json(200, user)
      : json(401, { code: "bad_jwt", message: "Not signed in" });
  }
  if (pathname === "/auth/v1/token") {
    const body = await readJson(request);
    const allowed =
      searchParams.get("grant_type") === "refresh_token" ||
      (body.email === TEST_USER.email && body.password === TEST_USER.password);
    return allowed
      ? json(200, createSession())
      : json(400, {
          code: "invalid_credentials",
          message: "Invalid login credentials",
        });
  }
  return json(404, { message: "Not covered by the test backend" });
});
server.listen(BACKEND_PORT, "127.0.0.1");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => postgrest.kill());
}
