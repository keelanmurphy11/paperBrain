/** Comparing episode and show names that different sites write differently. */

const FILLER = new Set(
  "a an and at by ep episode for from in is it no number of on or podcast show the to with s".split(" ")
);

export function words(text: string): string[] {
  const all = text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const useful = all.filter((word) => !FILLER.has(word));
  return useful.length ? useful : all;
}

/** 1 when both have the same words, 0 when they share none. */
export function similarity(a: string, b: string): number {
  const left = new Set(words(a));
  const right = new Set(words(b));
  if (!left.size || !right.size) return 0;
  const shared = [...left].filter((word) => right.has(word)).length;
  return (2 * shared) / (left.size + right.size);
}

/** How much of `part` appears in `whole`, from 0 to 1. */
export function coverage(part: string, whole: string): number {
  const wanted = new Set(words(part));
  if (!wanted.size) return 0;
  const present = new Set(words(whole));
  return [...wanted].filter((word) => present.has(word)).length / wanted.size;
}

/** How well a request names a show. "Diary of a CEO" is "The Diary Of A CEO with Steven Bartlett". */
export function showScore(request: string, show: string): number {
  const plain = (text: string) =>
    ` ${text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(" ")} `.replace(/^ the /, " ");
  const wanted = plain(request);
  const phrase = wanted.trim() && plain(show).startsWith(wanted) ? 0.95 : 0;
  return Math.max(phrase, similarity(request, show));
}

export type Asked = {
  /** The text without the episode number and filler. */
  text: string;
  number: number | null;
  latest: boolean;
};

const MARKED_NUMBER = /(?:#\s*|\b(?:episode|ep|number|no)\b\.?\s*#?\s*)(\d{1,4})\b/i;
const LAST_NUMBER = /(?:^|\s)(\d{1,4})\s*$/;
const LATEST = /\b(?:the\s+)?(?:latest|newest|most recent)(?:\s+(?:episode|one))?(?:\s+of)?\b/i;

/** Read "Huberman Lab 123" or "latest Huberman Lab". */
export function readRequest(input: string): Asked {
  const match = input.match(MARKED_NUMBER) ?? input.match(LAST_NUMBER);
  const latest = LATEST.test(input);
  let text = match ? input.replace(match[0], " ") : input;
  if (latest) text = text.replace(LATEST, " ");
  return {
    text: text.replace(/[\s,;:–-]+$/g, "").replace(/\s+/g, " ").trim(),
    number: match ? Number(match[1]) : null,
    latest,
  };
}

/** Whether a title carries this episode number, as in "#123" or "123: Title". */
export function titleHasNumber(title: string, number: number): boolean {
  const n = String(number);
  return (
    new RegExp(`(?:#\\s*|\\b(?:episode|ep|e|no)\\.?\\s*)0*${n}\\b`, "i").test(title) ||
    new RegExp(`^\\s*0*${n}\\s*[:.|–-]`).test(title) ||
    new RegExp(`[|–-]\\s*0*${n}\\s*$`).test(title)
  );
}
