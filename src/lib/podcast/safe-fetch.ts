import { isSafePublicHttpUrl } from "@/lib/url";

const MAX_REDIRECTS = 8;

/** Fetch a web address that came from outside, checking every redirect too. */
export async function safeFetch(
  url: string,
  options: { timeoutMs?: number; headers?: Record<string, string>; signal?: AbortSignal } = {}
): Promise<Response> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isSafePublicHttpUrl(current)) throw new Error("Address not allowed");
    const response = await fetch(current, {
      redirect: "manual",
      cache: "no-store",
      signal: options.signal ?? AbortSignal.timeout(options.timeoutMs ?? 10_000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; paperBrain/1.0)", ...options.headers },
    });
    const next = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !next) return response;
    await response.body?.cancel();
    current = new URL(next, current).toString();
  }
  throw new Error("Too many redirects");
}

export async function fetchJson<T>(url: string): Promise<T> {
  const response = await safeFetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as T;
}

/** Read text up to a limit, so a huge page can't fill the memory. */
export async function fetchText(url: string, maxBytes = 1_000_000): Promise<string> {
  const response = await safeFetch(url, { timeoutMs: 20_000 });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
    size += chunk.byteLength;
    if (size >= maxBytes) break;
  }
  return Buffer.concat(chunks).toString("utf8");
}
