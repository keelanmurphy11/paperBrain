"use client";

import { useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { MobileBackHeader } from "@/components/layout/MobileBackHeader";
import { PodcastForm } from "@/components/podcast/PodcastForm";
import { PodcastJobList } from "@/components/podcast/PodcastJobList";
import { podcastJobsQueryKey, usePodcastJobs } from "@/components/podcast/use-podcast-jobs";
import { useAppNav } from "@/hooks/use-app-nav";
import { HOME_PATH } from "@/lib/navigation";
import type { PodcastJob } from "@/lib/podcast/types";

export function PodcastView({ hasKey }: { hasKey: boolean }) {
  const queryClient = useQueryClient();
  const { goBack } = useAppNav();
  const jobs = usePodcastJobs();
  const list = useRef<HTMLDivElement>(null);

  function handleStarted(job: PodcastJob) {
    queryClient.setQueryData<PodcastJob[]>(podcastJobsQueryKey, (previous) => [
      job,
      ...(previous ?? []).filter((other) => other.id !== job.id),
    ]);
    // On a phone the list is below the form, so show that it has started.
    setTimeout(() => list.current?.scrollIntoView({ block: "nearest" }), 50);
  }

  return (
    <section className="flex h-full min-h-0 w-full flex-col bg-surface">
      <header className="shrink-0 border-b border-border-subtle pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="min-h-11 px-2 md:hidden">
          <MobileBackHeader onBack={() => goBack(HOME_PATH)} label="Folders" />
        </div>
        <div className="px-4 pb-4 pt-1 md:px-6 md:pb-5 md:pt-5">
          <h1 className="text-title tracking-tight text-foreground">Add podcast</h1>
          <p className="mt-1 text-sm text-muted">
            Gemini listens to the episode and writes the notes.
          </p>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-28 pt-5 md:px-6 md:pb-10">
        <div className="max-w-xl space-y-8">
          {hasKey ? null : (
            <p role="alert" className="rounded-lg bg-accent-subtle px-3 py-3 text-sm text-foreground">
              This needs a free Gemini key first. Add it in Vercel as{" "}
              <code className="font-mono text-[13px]">GEMINI_API_KEY</code>, then redeploy.
            </p>
          )}
          <PodcastForm disabled={!hasKey} onStarted={handleStarted} />
          <div ref={list}>
            <PodcastJobList
              jobs={jobs.data ?? []}
              failed={jobs.isError}
              onChanged={() => void queryClient.invalidateQueries({ queryKey: podcastJobsQueryKey })}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
