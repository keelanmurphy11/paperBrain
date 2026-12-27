"use client";

import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { notesQueryKey } from "@/hooks/use-notes";
import { toReviewQueryKey } from "@/hooks/use-review";
import { tagsQueryKey } from "@/hooks/use-tags";
import { continueJob, fetchJobs } from "@/lib/podcast/client";
import type { PodcastJob } from "@/lib/podcast/types";
import { toast } from "@/store/toast";

export const podcastJobsQueryKey = ["podcast-jobs"] as const;

const POLL_MS = 4_000;
const NUDGE_EVERY_MS = 30_000;

export function isActive(job: PodcastJob): boolean {
  return job.status === "queued" || job.status === "working" || job.status === "waiting";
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
  return useQuery({
    queryKey: podcastJobsQueryKey,
    queryFn: fetchJobs,
    refetchInterval: (query) => (query.state.data?.some(isActive) ? POLL_MS : false),
  });
}

/**
 * Runs wherever the app is open: restarts jobs that stopped, and shows a
 * finished note in the lists straight away.
 */
export function PodcastJobWatcher() {
  const queryClient = useQueryClient();
  const { data: jobs, dataUpdatedAt } = usePodcastJobs();
  const nudged = useRef(new Map<string, number>());
  const active = useRef(new Set<string>());

  useEffect(() => {
    if (!jobs) return;
    const now = Date.now();
    for (const job of jobs) {
      if (needsNudge(job, now) && now - (nudged.current.get(job.id) ?? 0) > NUDGE_EVERY_MS) {
        nudged.current.set(job.id, now);
        continueJob(job.id).catch((error) => console.error("Couldn’t continue the podcast", error));
      }
      if (job.status === "done" && active.current.has(job.id)) {
        void queryClient.invalidateQueries({ queryKey: notesQueryKey });
        void queryClient.invalidateQueries({ queryKey: toReviewQueryKey });
        void queryClient.invalidateQueries({ queryKey: tagsQueryKey() });
        toast(`Notes ready: ${job.episode.title}`, "success");
      }
    }
    active.current = new Set(jobs.filter(isActive).map((job) => job.id));
  }, [jobs, dataUpdatedAt, queryClient]);

  return null;
}
