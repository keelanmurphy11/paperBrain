"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchBacklinks, type Backlink } from "@/lib/links-api";

export function backlinksQueryKey(noteId: string) {
  return ["backlinks", noteId] as const;
}

export function useBacklinks(noteId: string | undefined) {
  return useQuery({
    queryKey: backlinksQueryKey(noteId ?? ""),
    queryFn: () => fetchBacklinks(noteId!),
    enabled: Boolean(noteId),
  });
}

export type { Backlink };
