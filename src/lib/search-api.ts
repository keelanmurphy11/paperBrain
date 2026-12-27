import { createClient } from "@/lib/supabase/client";
import type { FolderId } from "@/types";

/**
 * Why a note was found. "meaning": related, without using the words. "possible":
 * a weaker link in meaning, listed under "Might be related".
 */
const MATCHED_VIA = [
  "title",
  "content",
  "tag",
  "source",
  "meaning",
  "possible",
] as const;
export type SearchMatchedVia = (typeof MATCHED_VIA)[number];

export type SearchResultSource = {
  id: string;
  title: string | null;
  url: string;
  matched: boolean;
};

export type SearchResultTag = {
  id: string;
  name: string;
  matched: boolean;
};

export type SearchResult = {
  note_id: string;
  title: string;
  updated_at: string;
  rank: number;
  snippet: string;
  matched_via: SearchMatchedVia[];
  sources: SearchResultSource[];
  tags: SearchResultTag[];
  folder_id: FolderId | null;
  folder_name: string | null;
  folder_path: string | null;
};

type SearchNotesRow = {
  note_id: string;
  title: string;
  updated_at: string;
  rank: number;
  snippet: string;
  matched_via: string[] | null;
  sources: SearchResultSource[] | null;
  tags: SearchResultTag[] | null;
  folder_id: string | null;
  folder_name: string | null;
  folder_path: string | null;
};

function normalizeVia(via: string[] | null): SearchMatchedVia[] {
  return MATCHED_VIA.filter((value) => via?.includes(value));
}

export type SearchNotesOptions = {
  /** From readQueryMeaning. Without it, only words and spellings match. */
  meaning?: number[];
  limit?: number;
  folderId?: FolderId | null;
};

export async function searchNotes(
  query: string,
  options: SearchNotesOptions = {}
): Promise<SearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const supabase = createClient();
  const { data, error } = await supabase.rpc("find_notes", {
    search_query: trimmed,
    query_embedding: options.meaning ?? null,
    result_limit: options.limit ?? 25,
    folder_filter: options.folderId ?? null,
  });

  if (error) throw error;

  return ((data ?? []) as SearchNotesRow[]).map((row) => ({
    note_id: row.note_id,
    title: row.title ?? "",
    updated_at: row.updated_at,
    rank: row.rank ?? 0,
    snippet: row.snippet ?? "",
    matched_via: normalizeVia(row.matched_via),
    sources: Array.isArray(row.sources) ? row.sources : [],
    tags: Array.isArray(row.tags) ? row.tags : [],
    folder_id: row.folder_id,
    folder_name: row.folder_name,
    folder_path: row.folder_path,
  }));
}

const MEANING_FUNCTION = "search-meaning";

/** What a search means, as numbers the database compares with each note. */
export async function readQueryMeaning(
  query: string,
  signal?: AbortSignal
): Promise<number[]> {
  const { data, error } = await createClient().functions.invoke<{
    embedding: number[];
  }>(MEANING_FUNCTION, { body: { query }, signal, timeout: 8_000 });
  if (error) throw error;
  if (!data) throw new Error("No meaning returned");
  return data.embedding;
}

let reading: Promise<number> | null = null;

/**
 * Read the meaning of notes that are new or changed. Returns how many passages
 * were read. Safe to call often: calls made while one is running share it.
 */
export function readNewNotes(): Promise<number> {
  reading ??= readUntilDone().finally(() => {
    reading = null;
  });
  return reading;
}

async function readUntilDone(): Promise<number> {
  let total = 0;
  try {
    const supabase = createClient();
    for (;;) {
      const { data, error } = await supabase.functions.invoke<{
        read: number;
        more: boolean;
      }>(MEANING_FUNCTION, { body: { read: true } });
      if (error || !data) break;
      total += data.read;
      if (!data.more || data.read === 0) break;
    }
  } catch {
    // Search still works on words. The rest is read next time.
  }
  return total;
}
