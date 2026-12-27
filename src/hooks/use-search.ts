"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import {
  readNewNotes,
  readQueryMeaning,
  searchNotes,
  type SearchResult,
} from "@/lib/search-api";
import type { FolderId } from "@/types";

const SEARCH_KEY = "search";

export function searchQueryKey(
  query: string,
  folderId?: FolderId | null,
  matching: "words" | "meaning" = "words"
) {
  return [SEARCH_KEY, query, folderId ?? null, matching] as const;
}

export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}

/**
 * Search in two steps: matching words appear first, then the full results that
 * also know what the search means. If the second step fails, the first stays.
 */
export function useSearchNotes(
  query: string,
  enabled: boolean,
  folderId?: FolderId | null
) {
  const debouncedQuery = useDebouncedValue(query, 250);
  const trimmed = debouncedQuery.trim();
  const active = enabled && trimmed.length > 0;

  const words = useQuery({
    queryKey: searchQueryKey(trimmed, folderId),
    queryFn: () => searchNotes(trimmed, { folderId }),
    enabled: active,
  });
  const meaning = useQuery({
    queryKey: ["search-meaning", trimmed],
    queryFn: ({ signal }) => readQueryMeaning(trimmed, signal),
    // One or two letters don't mean anything yet.
    enabled: active && trimmed.length >= 3,
    staleTime: Infinity,
    retry: false,
  });
  const full = useQuery({
    queryKey: searchQueryKey(trimmed, folderId, "meaning"),
    queryFn: () => searchNotes(trimmed, { folderId, meaning: meaning.data }),
    enabled: active && Boolean(meaning.data),
  });

  return {
    data: full.data ?? words.data,
    isFetching: words.isFetching || meaning.isFetching || full.isFetching,
    isError: words.isError && !full.data,
    debouncedQuery: trimmed,
    isDebouncing: query.trim() !== trimmed,
  };
}

/**
 * Keeps the meaning of notes up to date: when the app opens or comes back to
 * the front, and whenever the returned function is called. An open search
 * refreshes when something new was read.
 */
export function useReadNewNotes(): () => void {
  const queryClient = useQueryClient();

  const read = useCallback(() => {
    void readNewNotes().then((count) => {
      if (count > 0) {
        void queryClient.invalidateQueries({ queryKey: [SEARCH_KEY] });
      }
    });
  }, [queryClient]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") read();
    };
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [read]);

  return read;
}

export type { SearchResult };
