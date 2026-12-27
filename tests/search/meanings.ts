/**
 * What the real model made of every text the tests use, so that tests need
 * neither the model nor the internet. Rebuild with update-meanings.ts.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const file = path.join(import.meta.dirname, "meanings.json");
type Kind = "query" | "passage";

const saved: Record<Kind, Record<string, string>> = existsSync(file)
  ? JSON.parse(readFileSync(file, "utf8"))
  : { query: {}, passage: {} };

/** Undefined when the text has not been recorded. */
export function savedMeaning(kind: Kind, text: string): number[] | undefined {
  const data = saved[kind][text];
  return data === undefined
    ? undefined
    : Array.from(new Int8Array(Buffer.from(data, "base64")), (value) => value / 127);
}

export function saveMeanings(all: Record<Kind, Map<string, number[]>>) {
  const encode = (values: number[]) => {
    // Scaled to the largest value; search only compares directions.
    const largest = Math.max(...values.map(Math.abs));
    const bytes = Int8Array.from(values, (value) => Math.round((value / largest) * 127));
    return Buffer.from(bytes.buffer).toString("base64");
  };
  const pack = (meanings: Map<string, number[]>) =>
    Object.fromEntries(
      [...meanings].sort().map(([text, values]) => [text, encode(values)])
    );
  writeFileSync(
    file,
    `${JSON.stringify({ query: pack(all.query), passage: pack(all.passage) }, null, 1)}\n`
  );
}
