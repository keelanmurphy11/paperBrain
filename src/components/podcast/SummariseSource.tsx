"use client";

import { Sparkles } from "lucide-react";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PodcastForm } from "@/components/podcast/PodcastForm";
import { PodcastJobList } from "@/components/podcast/PodcastJobList";
import { podcastJobsQueryKey, usePodcastJobs } from "@/components/podcast/use-podcast-jobs";
import type { PodcastJob } from "@/lib/podcast/types";
import { cn } from "@/lib/utils";

/**
 * The button in a note that has AI read or listen to a source. The panel and
 * the progress take the full width under the row of buttons.
 */
export function SummariseSource({ noteId }: { noteId: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const jobs = usePodcastJobs();
  const here = (jobs.data ?? []).filter(
    (job) => job.note_id === noteId && (job.status !== "done" || job.result !== null)
  );

  function handleStarted(job: PodcastJob) {
    queryClient.setQueryData<PodcastJob[]>(podcastJobsQueryKey, (previous) => [
      job,
      ...(previous ?? []).filter((other) => other.id !== job.id),
    ]);
    setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((now) => !now)}
        className={cn(
          "inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs text-muted-subtle",
          "transition-colors duration-fast ease-out hover:bg-hover hover:text-muted",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30",
          open && "bg-hover text-muted"
        )}
      >
        <Sparkles className="size-3.5" strokeWidth={1.75} aria-hidden />
        Summarise a source
      </button>
      {open || here.length ? (
        <div className="order-last w-full space-y-3">
          {open ? <PodcastForm noteId={noteId} onStarted={handleStarted} /> : null}
          <PodcastJobList
            jobs={here}
            onChanged={() => void queryClient.invalidateQueries({ queryKey: podcastJobsQueryKey })}
          />
        </div>
      ) : null}
    </>
  );
}
