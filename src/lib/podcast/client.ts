import {
  appleItemSchema,
  JOB_COLUMNS,
  type AppleAnswers,
  type AppleItem,
  type FindResult,
  type NeedsApple,
  type NewJob,
  type NoteResult,
  type PodcastJob,
  type SourceKind,
} from "@/lib/podcast/types";
import { createClient } from "@/lib/supabase/client";

export async function fetchJobs(): Promise<PodcastJob[]> {
  const { data, error } = await createClient()
    .from("podcast_jobs")
    .select(JOB_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return (data ?? []) as unknown as PodcastJob[];
}

export async function removeJob(id: string): Promise<void> {
  const { error } = await createClient().from("podcast_jobs").delete().eq("id", id);
  if (error) throw error;
}

/** Work out the episode, asking Apple from here when Apple refuses the server. */
export async function findEpisode(query: string, kind: SourceKind): Promise<FindResult> {
  const apple: AppleAnswers = {};
  for (let round = 0; round < 8; round++) {
    const result = await post<FindResult | NeedsApple>("/api/podcast/find", { query, kind, apple });
    if (!("askApple" in result)) return result;
    await Promise.all(
      result.askApple.map(async (url) => {
        apple[url] = await askApple(url);
      })
    );
  }
  throw new Error("Couldn’t find the episode. Try again, or paste a YouTube link.");
}

async function askApple(url: string): Promise<AppleItem[] | null> {
  if (!url.startsWith("https://itunes.apple.com/")) return null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        const { results = [] } = (await response.json()) as { results?: unknown[] };
        return results.flatMap((item) => {
          const { data } = appleItemSchema.safeParse(item);
          return data ? [{ ...data, description: data.description?.slice(0, 1500) }] : [];
        });
      }
    } catch {
      // Tried again below.
    }
    await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
  }
  return null;
}

export async function startJob(job: NewJob): Promise<PodcastJob> {
  // The server carries on with this sign-in after the app is closed, so give it
  // a full hour rather than whatever is left of the current one.
  await createClient().auth.refreshSession().catch(() => undefined);
  return post<PodcastJob>("/api/podcast/jobs", job);
}

/** The result is in the note now. */
export async function markAdded(id: string, heard: NoteResult["heard"]): Promise<void> {
  const { error } = await createClient()
    .from("podcast_jobs")
    .update({ state: { heard } })
    .eq("id", id);
  if (error) throw error;
}

export const continueJob = (id: string) => post(`/api/podcast/jobs/${id}/run`);
export const retryJob = (id: string) => post(`/api/podcast/jobs/${id}/run?retry=1`);

async function post<T>(url: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("No connection. Check your signal and try again.");
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) {
    throw new Error(data?.error ?? "Something went wrong. Try again.");
  }
  return data;
}

/** Google wants chunks in multiples of 256 KB. */
const CHUNK = 4 * 1024 * 1024;

/** Send a file straight to Google. Returns the name Google keeps it under. */
export async function uploadAudio(
  file: File,
  onProgress: (fraction: number) => void
): Promise<string> {
  const { uploadUrl, fileName } = await post<{ uploadUrl: string; fileName: string }>(
    "/api/podcast/upload",
    { name: file.name, type: file.type, size: file.size }
  );
  let sent = 0;
  let failures = 0;
  while (sent < file.size) {
    const chunk = file.slice(sent, sent + CHUNK);
    const last = sent + chunk.size === file.size;
    try {
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          "X-Goog-Upload-Offset": String(sent),
          "X-Goog-Upload-Command": last ? "upload, finalize" : "upload",
        },
        body: chunk,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      sent += chunk.size;
      failures = 0;
      onProgress(sent / file.size);
    } catch {
      failures += 1;
      if (failures > 5) throw new Error("The upload kept failing. Check your signal and try again.");
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** failures));
      sent = (await received(uploadUrl)) ?? sent;
    }
  }
  return fileName;
}

/** How much of an interrupted upload arrived, when Google says. */
async function received(uploadUrl: string): Promise<number | null> {
  try {
    const response = await fetch(uploadUrl, {
      method: "POST",
      headers: { "X-Goog-Upload-Command": "query" },
    });
    const size = response.headers.get("x-goog-upload-size-received");
    return response.ok && size !== null ? Number(size) : null;
  } catch {
    return null;
  }
}

/** Length in seconds, read by the browser. Null when it can't play the file. */
export function readAudioLength(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const audio = document.createElement("audio");
    const url = URL.createObjectURL(file);
    const finish = (seconds: number | null) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(seconds);
    };
    const timer = setTimeout(() => finish(null), 5_000);
    audio.preload = "metadata";
    audio.onloadedmetadata = () =>
      finish(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null);
    audio.onerror = () => finish(null);
    audio.src = url;
  });
}
