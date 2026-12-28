"use client";

import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { notesQueryKey } from "@/hooks/use-notes";
import { toReviewQueryKey } from "@/hooks/use-review";
import { sourcesQueryKey } from "@/hooks/use-sources";
import { noteTagsQueryKey, tagsQueryKey } from "@/hooks/use-tags";
import { addToNote } from "@/lib/podcast/add-to-note";
import { continueJob, fetchJobs } from "@/lib/podcast/client";
import type { PodcastJob } from "@/lib/podcast/types";
import { toast } from "@/store/toast";
import type { NoteSummary } from "@/types";

export const podcastJobsQueryKey = ["podcast-jobs"] as const;

const POLL_MS = 4_000;
const NUDGE_EVERY_MS = 30_000;

export function isActive(job: PodcastJob): boolean {
  return job.status === "queued" || job.status === "working" || job.status === "waiting";
}

/** Finished, and not yet in its note. */
export function isUnadded(job: PodcastJob): boolean {
  return job.status === "done" && job.result !== null && job.note_id !== null;
}

/** True when nothing is working on a job that could go on right now. */
export function needsNudge(job: PodcastJob, now: number): boolean {
  if (!isActive(job)) return false;
  if (job.resume_at && Date.parse(job.resume_at) > now) return false;
  if (job.lease_until) return Date.parse(job.lease_until) < now;
  // Give the run that was just asked for time to begin.
  return now - Date.parse(job.updated_at) > 10_000;
}

export function usePodcastJobs() {
  const queryClient = useQueryClient();
  // A note in the bin takes its summary once it is restored; don't ask until then
  const isGone = (job: PodcastJob) => {
    const notes = queryClient.getQueryData<NoteSummary[]>(notesQueryKey);
    return Boolean(notes && !notes.some((note) => note.id === job.note_id));
  };
  return useQuery({
    queryKey: podcastJobsQueryKey,
    queryFn: fetchJobs,
    refetchInterval: (query) =>
      query.state.data?.some((job) => isActive(job) || (isUnadded(job) && !isGone(job))) ? POLL_MS : false,
  });
}

/**
 * Runs wherever the app is open: restarts jobs that stopped, and adds finished
 * notes to the note they were asked for.
 */
export function PodcastJobWatcher() {
  const queryClient = useQueryClient();
  const { data: jobs, dataUpdatedAt } = usePodcastJobs();
  const nudged = useRef(new Map<string, number>());
  const adding = useRef(new Set<string>());

  useEffect(() => {
    if (!jobs) return;
    const now = Date.now();
    for (const job of jobs) {
      if (needsNudge(job, now) && now - (nudged.current.get(job.id) ?? 0) > NUDGE_EVERY_MS) {
        nudged.current.set(job.id, now);
        continueJob(job.id).catch((error) => console.error("Couldn’t continue the job", error));
      }
      if (isUnadded(job) && !adding.current.has(job.id)) {
        adding.current.add(job.id);
        addToNote(job)
          .then((added) => {
            if (!added) return;
            toast(`Notes added: ${job.result!.title}`, "success");
            const noteId = job.note_id!;
            void queryClient.invalidateQueries({ queryKey: sourcesQueryKey(noteId) });
            void queryClient.invalidateQueries({ queryKey: noteTagsQueryKey(noteId) });
            void queryClient.invalidateQueries({ queryKey: tagsQueryKey() });
            void queryClient.invalidateQueries({ queryKey: podcastJobsQueryKey });
            void queryClient.invalidateQueries({ queryKey: toReviewQueryKey });
          })
          .catch((error) => console.error("Couldn’t add the notes yet", error))
          .finally(() => adding.current.delete(job.id));
      }
    }
  }, [jobs, dataUpdatedAt, queryClient]);

  return null;
}
