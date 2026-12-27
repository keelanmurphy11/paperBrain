"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchSimplification, fetchToReview, setReviewed } from "@/lib/review/review-api";
import { toast } from "@/store/toast";
import type { NoteId } from "@/types";

export const toReviewQueryKey = ["to-review"] as const;

export function simplificationQueryKey(noteId: NoteId) {
  return ["simplification", noteId] as const;
}

export function useToReview() {
  return useQuery({ queryKey: toReviewQueryKey, queryFn: fetchToReview });
}

export function useSimplification(noteId: NoteId) {
  return useQuery({
    queryKey: simplificationQueryKey(noteId),
    queryFn: () => fetchSimplification(noteId),
  });
}

/** Mark a note as reviewed, or put it back on the list. */
export function useSetReviewed() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ noteId, reviewed }: { noteId: NoteId; reviewed: boolean }) =>
      setReviewed(noteId, reviewed),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: toReviewQueryKey }),
    onError: () => toast("Couldn’t save that. Check your connection and try again.", "error"),
  });
}
