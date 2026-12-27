"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createSource,
  fetchSourcesForNote,
  type CreateSourcePayload,
} from "@/lib/sources-api";
import type { Source } from "@/types";

export function sourcesQueryKey(noteId: string) {
  return ["sources", noteId] as const;
}

export function useNoteSources(noteId: string | undefined) {
  return useQuery({
    queryKey: sourcesQueryKey(noteId ?? ""),
    queryFn: () => fetchSourcesForNote(noteId!),
    enabled: Boolean(noteId),
    // A stale list could put a source removed on another device back in the note
    refetchOnMount: "always",
  });
}

export function useCreateSource(noteId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: Omit<CreateSourcePayload, "noteId">) =>
      createSource({ ...payload, noteId }),
    onSuccess: (source) => {
      queryClient.setQueryData<Source[]>(sourcesQueryKey(noteId), (prev) => {
        if (!prev) return [source];
        if (prev.some((s) => s.id === source.id)) return prev;
        return [...prev, source];
      });
    },
  });
}
