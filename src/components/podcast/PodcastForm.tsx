"use client";

import { FileAudio, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { findEpisode, readAudioLength, startJob, uploadAudio } from "@/lib/podcast/client";
import { formatTime } from "@/lib/podcast/time";
import {
  DETAILS,
  isWritten,
  SOURCE_KINDS,
  type Detail,
  type Episode,
  type PodcastJob,
  type SourceKind,
} from "@/lib/podcast/types";
import { cn } from "@/lib/utils";

const DETAIL_LABELS: Record<Detail, string> = {
  short: "Short",
  medium: "Medium",
  detailed: "Detailed",
};
const KINDS: Record<
  SourceKind,
  { label: string; field: string; placeholder: string; help: string; accept: string | null }
> = {
  podcast: {
    label: "Podcast",
    field: "Podcast episode",
    placeholder: "Link, or show and episode",
    help: "Spotify, Apple Podcasts or YouTube link, or something like “Huberman Lab 123”.",
    accept: "audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac",
  },
  video: {
    label: "YouTube",
    field: "YouTube video",
    placeholder: "Video name and channel, or link",
    help: "Something like “David Roach heat training”. If several fit, you pick one.",
    accept: null,
  },
  study: {
    label: "Study",
    field: "Scientific study",
    placeholder: "Link to the full study",
    help: "A link to the full text. If it’s behind a paywall, upload the PDF.",
    accept: "application/pdf,.pdf",
  },
  article: {
    label: "Article",
    field: "Article",
    placeholder: "Article link",
    help: "Paste the link, or upload a PDF of it.",
    accept: "application/pdf,.pdf",
  },
};

const REMEMBERED = "paperbrain-podcast-choices";

// 16px text stops iPhones zooming in when a field is tapped.
const FIELD =
  "w-full rounded-lg border border-border bg-background px-3 py-2.5 text-base text-foreground outline-none placeholder:text-muted-subtle focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-60";
const LABEL = "mb-1.5 block text-sm font-medium text-foreground";

type PodcastFormProps = {
  noteId: string;
  onStarted: (job: PodcastJob) => void;
};

export function PodcastForm({ noteId, onStarted }: PodcastFormProps) {
  const [kind, setKind] = useState<SourceKind>("podcast");
  const fileInput = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [focus, setFocus] = useState("");
  const [detail, setDetail] = useState<Detail>("medium");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<{ episodes: Episode[]; message?: string } | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(REMEMBERED) ?? "{}") as Record<string, unknown>;
      const savedDetail = DETAILS.find((option) => option === saved.detail);
      if (savedDetail) setDetail(savedDetail);
    } catch {
      // Nothing remembered, or storage is off.
    }
  }, []);

  function changeSource(change: () => void) {
    change();
    setChoices(null);
    setError(null);
  }

  async function start(episode: Episode) {
    let ready = episode;
    if (file) {
      const seconds = isWritten(kind) ? null : await readAudioLength(file);
      const release = await keepScreenOn();
      try {
        setBusy("Uploading 0%");
        const fileName = await uploadAudio(file, (fraction) =>
          setBusy(`Uploading ${Math.round(fraction * 100)}%`)
        );
        ready = {
          ...episode,
          seconds: seconds ?? episode.seconds,
          routes: [{ kind: "upload", fileName }],
        };
      } finally {
        release();
      }
    }
    setBusy("Starting");
    const job = await startJob({
      episode: ready,
      focus: focus.trim(),
      detail,
      noteId,
    });
    try {
      localStorage.setItem(REMEMBERED, JSON.stringify({ detail }));
    } catch {
      // Only a convenience.
    }
    onStarted(job);
    setQuery("");
    setFocus("");
    setFile(null);
    setChoices(null);
  }

  async function attempt(action: () => Promise<void>) {
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const asked = query.trim();
    if (!asked && !file) {
      setError(isWritten(kind) ? "Add a link or a PDF." : "Add a link or a file.");
      return;
    }
    void attempt(async () => {
      if (file && (!asked || isWritten(kind))) return start(fileEpisode(file, kind));
      setBusy(isWritten(kind) ? "Checking it can be read" : "Finding it");
      const found = await findEpisode(asked, kind);
      if (found.certain) return start(found.episodes[0]);
      // The file is what counts, so an episode no directory knows is fine.
      if (file && !found.episodes.length) {
        return start({ ...fileEpisode(file, kind), ...(/^https?:/i.test(asked) ? {} : { title: asked }) });
      }
      setChoices(found);
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-2 space-y-4 rounded-lg border border-border-subtle bg-background/70 p-3"
    >
      <fieldset disabled={busy !== null}>
        <legend className="sr-only">What kind of source?</legend>
        <div className="grid grid-cols-4 gap-1 rounded-lg bg-background p-1">
          {SOURCE_KINDS.map((option) => (
            <Choice
              key={option}
              name="kind"
              value={option}
              label={KINDS[option].label}
              checked={kind === option}
              onChange={() =>
                changeSource(() => {
                  setKind(option);
                  setFile(null);
                })
              }
            />
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="podcast-query" className={LABEL}>
          {file ? (isWritten(kind) ? "Link (not needed)" : "Which episode is it? (optional)") : KINDS[kind].field}
        </label>
        <input
          id="podcast-query"
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          enterKeyHint="go"
          value={query}
          onChange={(event) => changeSource(() => setQuery(event.target.value))}
          disabled={busy !== null}
          placeholder={KINDS[kind].placeholder}
          aria-describedby="podcast-query-help"
          className={FIELD}
        />
        <p id="podcast-query-help" className="mt-1.5 text-[13px] text-muted">
          {KINDS[kind].help}
        </p>

        <input
          ref={fileInput}
          type="file"
          accept={KINDS[kind].accept ?? undefined}
          className="hidden"
          aria-label="File"
          onChange={(event) => {
            const picked = event.target.files?.[0] ?? null;
            event.target.value = "";
            if (picked) changeSource(() => setFile(picked));
          }}
        />
        {file ? (
          <div className="mt-2 flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-background pl-3 text-sm text-foreground">
            <FileAudio className="size-4 shrink-0 text-muted" strokeWidth={1.75} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
            <button
              type="button"
              aria-label="Remove file"
              disabled={busy !== null}
              onClick={() => changeSource(() => setFile(null))}
              className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-hover disabled:opacity-60"
            >
              <X className="size-4" strokeWidth={1.75} aria-hidden />
            </button>
          </div>
        ) : KINDS[kind].accept ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => fileInput.current?.click()}
            className="mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-sm text-accent hover:text-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-60"
          >
            <FileAudio className="size-4" strokeWidth={1.75} aria-hidden />
            {isWritten(kind) ? "Upload a PDF instead" : "Upload an audio file instead"}
          </button>
        ) : null}
      </div>

      <div>
        <label htmlFor="podcast-focus" className={LABEL}>
          What should the notes focus on?
        </label>
        <textarea
          id="podcast-focus"
          rows={3}
          maxLength={1000}
          value={focus}
          onChange={(event) => setFocus(event.target.value)}
          disabled={busy !== null}
          placeholder="Building muscle: sets, reps and protein. Leave empty for the main ideas."
          className={cn(FIELD, "resize-none")}
        />
      </div>

      <fieldset disabled={busy !== null}>
        <legend className={LABEL}>How detailed?</legend>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-background p-1">
          {DETAILS.map((option) => (
            <Choice
              key={option}
              name="detail"
              value={option}
              label={DETAIL_LABELS[option]}
              checked={detail === option}
              onChange={() => setDetail(option)}
            />
          ))}
        </div>
      </fieldset>

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      {choices ? (
        <EpisodeChoices
          {...choices}
          disabled={busy !== null}
          onPick={(episode) => void attempt(() => start(episode))}
        />
      ) : null}

      <div>
        <button
          type="submit"
          disabled={busy !== null}
          className="flex min-h-12 w-full items-center justify-center rounded-lg bg-accent px-4 text-base font-medium text-white transition-colors duration-fast ease-out hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 disabled:opacity-60 md:w-auto md:min-w-44"
        >
          <span aria-live="polite">{busy ? `${busy}…` : "Make notes"}</span>
        </button>
        {busy?.startsWith("Uploading") ? (
          <p className="mt-2 text-[13px] text-muted">
            Keep Paperbrain open until the upload finishes. After that you can close it.
          </p>
        ) : null}
      </div>
    </form>
  );
}

function Choice({
  name,
  value,
  label,
  checked,
  onChange,
}: {
  name: string;
  value: string;
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label
      className={cn(
        "flex min-h-11 cursor-pointer items-center justify-center rounded-md text-sm transition-colors duration-fast ease-out",
        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40",
        checked ? "bg-surface font-medium text-foreground shadow-sm" : "text-muted hover:text-foreground"
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        className="sr-only"
      />
      {label}
    </label>
  );
}

function EpisodeChoices({
  episodes,
  message,
  disabled,
  onPick,
}: {
  episodes: Episode[];
  message?: string;
  disabled: boolean;
  onPick: (episode: Episode) => void;
}) {
  if (!episodes.length) {
    return (
      <p role="status" className="text-sm text-foreground">
        {message}
      </p>
    );
  }
  const which = episodes[0].kind === "video" ? "Which video?" : "Which episode?";
  return (
    <div role="group" aria-label={which}>
      <p className="mb-1.5 text-sm font-medium text-foreground">
        {episodes.length === 1 ? "Is it this one?" : which}
      </p>
      {message ? <p className="mb-2 text-[13px] text-muted">{message}</p> : null}
      <ul className="divide-y divide-border-subtle overflow-hidden rounded-lg border border-border">
        {episodes.map((episode, index) => (
          <li key={`${episode.url}-${index}`}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(episode)}
              className="block min-h-11 w-full px-3 py-2.5 text-left hover:bg-hover focus-visible:bg-hover focus-visible:outline-none disabled:opacity-60"
            >
              <span className="block text-sm text-foreground">{episode.title}</span>
              <span className="mt-0.5 block text-[13px] text-muted">{episodeFacts(episode)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function episodeFacts(episode: Episode): string {
  return [
    episode.show,
    episode.publishedOn &&
      new Date(`${episode.publishedOn}T12:00:00`).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    episode.seconds && formatTime(episode.seconds),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** For a file with no episode named: its own name, and a link that searches for it. */
function fileEpisode(file: File, kind: SourceKind): Episode {
  const title =
    file.name.replace(/\.\w+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 500) || "Uploaded audio";
  const search = isWritten(kind)
    ? "https://scholar.google.com/scholar?q="
    : "https://podcasts.apple.com/search?term=";
  return {
    kind,
    title,
    show: null,
    url: `${search}${encodeURIComponent(title)}`,
    publishedOn: null,
    seconds: null,
    description: null,
    routes: [],
  };
}

/** Phones pause an upload when the screen locks. */
async function keepScreenOn(): Promise<() => void> {
  try {
    const lock = await navigator.wakeLock.request("screen");
    return () => void lock.release().catch(() => undefined);
  } catch {
    return () => undefined;
  }
}
