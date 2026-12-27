"use client";

import { LoaderCircle, X } from "lucide-react";
import { useState } from "react";
import { episodeFacts } from "@/components/podcast/PodcastForm";
import { isActive } from "@/components/podcast/use-podcast-jobs";
import { useAppNav } from "@/hooks/use-app-nav";
import { removeJob, retryJob } from "@/lib/podcast/client";
import type { PodcastJob } from "@/lib/podcast/types";
import { toast } from "@/store/toast";

type PodcastJobListProps = {
  jobs: PodcastJob[];
  failed: boolean;
  onChanged: () => void;
};

export function PodcastJobList({ jobs, failed, onChanged }: PodcastJobListProps) {
  if (failed) {
    return (
      <p role="alert" className="text-sm text-danger">
        Couldn’t load your podcasts. Check your connection and reopen this page.
      </p>
    );
  }
  if (!jobs.length) return null;
  return (
    <section aria-labelledby="podcast-jobs">
      <h2 id="podcast-jobs" className="text-sm font-medium text-foreground">
        Your podcasts
      </h2>
      {jobs.some(isActive) ? (
        <p className="mt-1 text-[13px] text-muted">
          You can close Paperbrain. The note appears in your folder when it’s ready.
        </p>
      ) : null}
      <ul className="mt-2 divide-y divide-border-subtle border-y border-border-subtle">
        {jobs.map((job) => (
          <JobRow key={job.id} job={job} onChanged={onChanged} />
        ))}
      </ul>
    </section>
  );
}

function JobRow({ job, onChanged }: { job: PodcastJob; onChanged: () => void }) {
  const { openNote } = useAppNav();
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      onChanged();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Something went wrong. Try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex items-start gap-2 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground">{job.episode.title}</p>
        <p className="mt-0.5 truncate text-[13px] text-muted">{episodeFacts(job.episode)}</p>
        <JobStatusLine job={job} />
        {job.status === "done" && job.note_id ? (
          <button type="button" onClick={() => openNote(job.note_id!)} className={ACTION}>
            Open note
          </button>
        ) : null}
        {job.status === "failed" ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => retryJob(job.id))}
            className={ACTION}
          >
            Try again
          </button>
        ) : null}
      </div>
      <button
        type="button"
        disabled={busy}
        aria-label={`${isActive(job) ? "Stop" : "Remove from list"}: ${job.episode.title}`}
        onClick={() => void run(() => removeJob(job.id))}
        className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-subtle hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-60"
      >
        <X className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
    </li>
  );
}

const ACTION =
  "-ml-2 inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-medium text-accent hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-60";

function JobStatusLine({ job }: { job: PodcastJob }) {
  if (job.status === "failed") {
    return (
      <p role="alert" className="mt-1.5 text-sm text-danger">
        {job.error}
      </p>
    );
  }
  if (job.status === "done") {
    return job.note_id ? null : <p className="mt-1.5 text-sm text-muted">The note was deleted.</p>;
  }
  if (job.status === "waiting" && job.resume_at) {
    const time = new Date(job.resume_at).toLocaleString(undefined, {
      weekday: "long",
      hour: "numeric",
      minute: "2-digit",
    });
    return (
      <p className="mt-1.5 text-sm text-foreground">
        {job.progress}. It carries on when you open Paperbrain after {time}.
      </p>
    );
  }
  return (
    <p role="status" className="mt-1.5 flex items-center gap-1.5 text-sm text-foreground">
      <LoaderCircle
        className="size-3.5 shrink-0 text-muted motion-safe:animate-spin"
        strokeWidth={2}
        aria-hidden
      />
      {job.progress || "Starting"}…
    </p>
  );
}
