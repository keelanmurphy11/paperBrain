import { AiError, type Ai, type AiAnswer, type AiRequest, type Clip, type Media } from "@/lib/ai/types";
import { buildNote } from "@/lib/podcast/note-doc";
import {
  combinePrompt,
  coverParts,
  INSTRUCTIONS,
  listenPrompt,
  notesJsonSchema,
  readingPrompt,
  READING_INSTRUCTIONS,
  readNotes,
  shiftTimes,
  type Notes,
} from "@/lib/podcast/notes";
import type { Page } from "@/lib/podcast/page";
import { parseTime } from "@/lib/podcast/time";
import { copyAudio } from "@/lib/podcast/transfer";
import {
  isWritten,
  PodcastError,
  type NoteResult,
  type Detail,
  type Episode,
  type JobStatus,
  type Route,
} from "@/lib/podcast/types";

/**
 * Turns one episode into a note, in small steps that are saved as they finish.
 * Any later run carries on from the last saved step, so a server time limit or
 * a crash costs one step at most. Google keeps working on a request between
 * runs.
 */

/** Longest stretch per request. Keeps detail, and stays inside a minute's limit. */
const PART_SECONDS = 45 * 60;
/** Gemini's free limit is thought to be 250,000 a minute. Leaves some room. */
const TOKENS_PER_MINUTE = 200_000;
const MINUTE = 60_000;
/** Copying a long episode needs a good part of one run. */
const COPY_TIME = 150_000;
const MAX_TRIES = 3;

type Work = {
  /** The running request. */
  id?: string;
  tries?: number;
  notes?: Notes;
};
type Part = Work & { clip: Clip | null };

export type JobState = {
  route?: number;
  /** For YouTube: the transcript is tried first, then the sound. */
  layer?: "transcript" | "audio";
  copyTries?: number;
  file?: { name: string; uri?: string; mimeType?: string };
  seconds?: number | null;
  /** The words of a study or article. */
  text?: string;
  /** Finished, and waiting for the app to add it to the note. */
  result?: NoteResult;
  parts?: Part[];
  combined?: Work;
  model?: number;
  limitWaits?: number;
  busyWaits?: number;
  /** Don't ask Gemini before this time, even in a new run. */
  notBefore?: number;
  sent?: { at: number; tokens: number }[];
  /** Why each earlier way of getting the episode failed. */
  problems?: string[];
};

export type JobRow = {
  id: string;
  status: JobStatus;
  episode: Episode;
  focus: string;
  detail: Detail;
  state: JobState;
};

export type JobPatch = {
  status?: JobStatus;
  episode?: Episode;
  state?: JobState;
  progress?: string;
  error?: string | null;
  resume_at?: string | null;
};

export type JobDeps = {
  ai: Ai;
  /** Save progress. Throws LeaseLost when the job was deleted or taken over. */
  save: (patch: JobPatch) => Promise<void>;
  saveNote: (result: NoteResult) => Promise<void>;
  readPage: (url: string) => Promise<Page>;
  findOnYoutube: (episode: Episode) => Promise<Episode | null>;
  /** When this run must stop, in milliseconds since 1970. */
  deadline: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  newId?: () => string;
};

export class LeaseLost extends Error {}

/** This way of getting the episode won't work. Try the next one. */
class RouteFailed extends Error {}

/** "more" means there is work left and the job should be run again now. */
export type RunResult = "finished" | "more";

export async function runJob(job: JobRow, deps: JobDeps): Promise<RunResult> {
  const { ai, save, deadline } = deps;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const state: JobState = structuredClone(job.state ?? {});
  let episode = job.episode;
  let progress = "";

  const timeLeft = () => deadline - now();
  const keep = (text = progress) => {
    progress = text;
    return save({ status: "working", state, progress, error: null, resume_at: null });
  };

  class OutOfTime extends Error {}
  const pause = async (ms: number) => {
    if (timeLeft() <= ms) throw new OutOfTime();
    await sleep(ms);
  };

  const holdOff = async (reason: string, ms: number) => {
    state.notBefore = now() + ms;
    await keep(reason);
    await pause(ms);
  };

  function route(): Route {
    const current = episode.routes[state.route ?? 0];
    if (!current) throw new RouteFailed("No way to hear this episode");
    return current;
  }

  function resetMedia() {
    delete state.file;
    delete state.seconds;
    delete state.parts;
    delete state.combined;
    delete state.copyTries;
    delete state.layer;
    delete state.text;
  }

  async function nextRoute(problem: string) {
    if (route().kind === "youtube" && state.layer !== "audio") {
      state.problems = [...(state.problems ?? []), `YouTube transcript: ${problem}`];
      resetMedia();
      state.layer = "audio";
      return keep();
    }
    state.problems = [...(state.problems ?? []), `${route().kind}: ${problem}`];
    resetMedia();
    state.route = (state.route ?? 0) + 1;
    if (
      !isWritten(episode.kind) &&
      state.route >= episode.routes.length &&
      !episode.routes.some((r) => r.kind === "youtube")
    ) {
      const video = await deps.findOnYoutube(episode).catch(() => null);
      if (video) {
        episode = { ...episode, routes: [...episode.routes, ...video.routes] };
        await save({ episode });
      }
    }
    if (state.route >= episode.routes.length) throw new PodcastError(outOfRoutes(episode));
    return keep();
  }

  /** Get to the point where Gemini can hear the episode. */
  async function prepare(): Promise<Media | undefined> {
    const current = route();
    if (current.kind === "page" && state.text === undefined && !state.file) {
      await keep("Reading it");
      const page = await deps.readPage(current.url);
      if (page.kind === "text") {
        state.text = page.text;
        await keep();
      } else {
        await copy(page.url);
      }
    }
    if (current.kind === "page" && state.text !== undefined) return undefined;
    if (current.kind === "youtube") {
      return { kind: "youtube", videoId: current.videoId, layer: state.layer ?? "transcript" };
    }
    if (current.kind === "upload") state.file ??= { name: current.fileName };
    if (current.kind === "feed" && !state.file) await copy(current.url);

    while (!state.file!.uri) {
      const file = await ai.getFile(state.file!.name).catch((error) => {
        if (error instanceof AiError && error.kind === "missing") return null;
        throw error;
      });
      if (!file) {
        if (current.kind === "upload") throw new PodcastError(UPLOAD_GONE);
        throw new RouteFailed("Google lost the audio file");
      }
      if (file.state === "failed") throw new RouteFailed("Google couldn’t read the audio file");
      if (file.state === "ready") {
        state.file = { name: state.file!.name, uri: file.uri, mimeType: file.mimeType };
        await keep();
      } else {
        await pause(5_000);
      }
    }
    return { kind: "file", uri: state.file!.uri!, mimeType: state.file!.mimeType! };
  }

  async function copy(url: string) {
    if (timeLeft() < COPY_TIME) throw new OutOfTime();
    state.copyTries = (state.copyTries ?? 0) + 1;
    if (state.copyTries > MAX_TRIES) throw new RouteFailed("The audio kept failing to download");
    await keep("Getting the audio");
    const name = `files/pb-${newId()}`;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), Math.max(0, timeLeft() - 10_000));
    try {
      await copyAudio({
        url,
        signal: stop.signal,
        openUpload: (file) => ai.startUpload({ name, ...file }),
        onProgress: (sent, size) =>
          keep(size ? `Getting the audio (${Math.round((sent / size) * 100)}%)` : undefined),
      });
    } catch (error) {
      if (error instanceof LeaseLost || error instanceof AiError) throw error;
      if (timeLeft() < 15_000) throw new OutOfTime();
      console.error("Copying the episode failed", error);
      await pause(3_000);
      return copy(url);
    } finally {
      clearTimeout(timer);
    }
    state.file = { name };
    await keep();
  }

  /** Stay under the free limit by spreading requests over the minutes. */
  async function waitForRoom(tokens: number) {
    for (;;) {
      const recent = (state.sent ?? []).filter((entry) => now() - entry.at < MINUTE);
      state.sent = recent;
      const used = recent.reduce((sum, entry) => sum + entry.tokens, 0);
      if (!recent.length || used + tokens <= TOKENS_PER_MINUTE) return;
      await pause(recent[0].at + MINUTE - now() + 500);
    }
  }

  async function start(work: Work, request: Omit<AiRequest, "model">, tokens: number) {
    await waitForRoom(tokens);
    work.id = await ai.start({ ...request, model: ai.models[state.model ?? 0] });
    state.sent = [...(state.sent ?? []), { at: now(), tokens }];
    await keep();
  }

  /** Check a running request. True once its notes are in. */
  async function collect(work: Work): Promise<boolean> {
    let answer: AiAnswer;
    try {
      answer = await ai.check(work.id!);
    } catch (error) {
      if (!(error instanceof AiError) || error.kind !== "missing") throw error;
      answer = { status: "failed", error: new AiError("busy", "The request expired") };
    }
    if (answer.status === "working") return false;
    delete work.id;
    if (answer.status === "failed") throw answer.error;
    const notes = readNotes(answer.text);
    if (!notes) {
      work.tries = (work.tries ?? 0) + 1;
      if (work.tries >= MAX_TRIES) {
        throw new PodcastError("Gemini’s notes came back unreadable three times. Tap Try again.");
      }
      return false;
    }
    work.notes = notes;
    state.limitWaits = 0;
    state.busyWaits = 0;
    return true;
  }

  async function step(): Promise<boolean> {
    if (state.notBefore && state.notBefore > now()) await pause(state.notBefore - now());
    const media = await prepare();
    const written = isWritten(episode.kind);
    if (written) state.seconds = null;
    if (state.seconds === undefined && media) {
      const measured = await ai.measure(media);
      // The file itself is the better guide: adverts make it longer than listed.
      state.seconds = (media.kind === "file" ? measured : null) ?? episode.seconds ?? measured;
      await keep();
    }
    state.parts ??= planParts(state.seconds ?? null).map((clip) => ({ clip }));
    const { parts } = state;
    const asked = { episode, focus: job.focus, detail: job.detail };
    const base = {
      instructions: written ? READING_INSTRUCTIONS : INSTRUCTIONS,
      schema: notesJsonSchema,
    };

    for (;;) {
      for (const part of parts) {
        if (part.notes || part.id) continue;
        const done = parts.filter((other) => other.notes).length;
        await keep(
          parts.length > 1
            ? `Listening (${done} of ${parts.length} parts done)`
            : written
              ? "Writing the notes"
              : "Listening"
        );
        await start(
          part,
          {
            ...base,
            prompt: written
              ? readingPrompt(asked, state.text ?? null)
              : listenPrompt(asked, part.clip, parts.length),
            media,
            clip: part.clip ?? undefined,
          },
          written || !media
            ? Math.ceil((state.text?.length ?? 60_000) / 3)
            : mediaTokens(media, part.clip, state.seconds ?? null)
        );
      }
      for (const part of parts) {
        if (!part.id) continue;
        if (await collect(part)) {
          part.notes = shiftTimes(
            part.notes!,
            part.clip ?? { start: 0, end: null },
            state.seconds ?? null
          );
          const done = parts.filter((other) => other.notes).length;
          await keep(parts.length > 1 ? `Listening (${done} of ${parts.length} parts done)` : undefined);
        }
      }
      if (parts.every((part) => part.notes)) break;
      if (parts.every((part) => part.notes || part.id)) await pause(5_000);
    }

    // Quiet parts are fine. Nothing at all means Gemini never got the episode.
    const heard = parts.map((part) => part.notes!).filter((notes) => notes.heard && notes.topics.length);
    if (written && parts.some((part) => part.notes!.complete === false)) {
      throw new PodcastError(PARTIAL);
    }
    if (!heard.length) {
      throw new RouteFailed(written ? "Gemini found no text" : "Gemini heard no speech");
    }

    let notes = heard[0];
    if (heard.length > 1) {
      state.combined ??= {};
      while (!state.combined.notes) {
        if (!state.combined.id) {
          const prompt = combinePrompt(asked, heard);
          await keep("Writing the note");
          await start(state.combined, { ...base, prompt }, Math.ceil(prompt.length / 3));
        }
        if (!(await collect(state.combined)) && state.combined.id) await pause(4_000);
      }
      notes = state.combined.notes;
      if (!notes.topics.length) throw new PodcastError("Gemini returned an empty note. Tap Try again.");
    }
    notes = coverParts(notes, parts.map((part) => ({ clip: part.clip, notes: part.notes! })));

    const current = route();
    const spans = parts.map((part) => {
      const times = part.notes!.topics.flatMap((topic) => topic.bullets);
      const inOrder = times
        .map((bullet) => bullet.time)
        .filter(Boolean)
        .sort((a, b) => parseTime(a)! - parseTime(b)!);
      return {
        from: part.clip?.start ?? 0,
        bullets: times.length,
        first: inOrder[0] ?? "",
        last: inOrder.at(-1) ?? "",
      };
    });
    await deps.saveNote({
      ...buildNote({
        episode,
        focus: job.focus,
        notes,
        videoId: current.kind === "youtube" ? current.videoId : null,
        sourceId: job.id,
      }),
      heard: spans,
    });
    return true;
  }

  async function handle(error: unknown): Promise<"stop" | "go on"> {
    if (error instanceof RouteFailed) {
      await nextRoute(error.message);
      return "go on";
    }
    if (!(error instanceof AiError)) throw error;
    console.error(`Gemini: ${error.kind}: ${error.message}`);
    const backup = (state.model ?? 0) + 1 < ai.models.length;
    const switchModel = () => {
      state.model = (state.model ?? 0) + 1;
      state.limitWaits = 0;
      state.busyWaits = 0;
      return keep();
    };
    switch (error.kind) {
      case "key":
        throw new PodcastError(
          "Gemini didn’t accept the key. Check GEMINI_API_KEY in Vercel, redeploy, then tap Try again."
        );
      case "minute-limit":
      case "day-limit": {
        state.limitWaits = (state.limitWaits ?? 0) + 1;
        if (error.kind === "minute-limit" && state.limitWaits <= 3) {
          await holdOff("Waiting for Gemini’s free limit", MINUTE + 5_000);
          return "go on";
        }
        if (backup) {
          await switchModel();
          return "go on";
        }
        const current = route();
        if (error.kind === "minute-limit" && current.kind === "youtube" && state.layer === "audio") {
          // Google may count the whole video's sound for every part, which can
          // never fit in the free minute. Waiting won't help.
          state.model = 0;
          state.limitWaits = 0;
          await nextRoute("too long for the free limit");
          return "go on";
        }
        // Both allowances are gone until Google resets them. Start afresh then.
        state.model = 0;
        state.limitWaits = 0;
        await save({
          status: "waiting",
          state,
          progress: "Today’s free Gemini allowance is used up",
          resume_at: new Date(nextReset(now())).toISOString(),
        });
        return "stop";
      }
      case "busy": {
        state.busyWaits = (state.busyWaits ?? 0) + 1;
        if (state.busyWaits > 4) {
          if (backup) {
            await switchModel();
            return "go on";
          }
          throw new PodcastError("Gemini is overloaded right now. Tap Try again in a while.");
        }
        await holdOff("Gemini is busy. Trying again", 10_000 * state.busyWaits);
        return "go on";
      }
      case "missing":
      case "rejected": {
        const heard = state.parts?.length && state.parts.every((part) => part.notes);
        if (error.kind === "missing" && /model/i.test(error.message) && backup) {
          await switchModel();
          return "go on";
        }
        if (heard) throw new PodcastError("Gemini couldn’t write the note. Tap Try again.");
        if (error.kind === "missing" && route().kind === "upload") throw new PodcastError(UPLOAD_GONE);
        await nextRoute(error.message);
        return "go on";
      }
    }
  }

  try {
    for (;;) {
      try {
        if (await step()) return "finished";
      } catch (error) {
        if ((await handle(error)) === "stop") return "finished";
      }
    }
  } catch (error) {
    if (error instanceof LeaseLost) return "finished";
    if (error instanceof OutOfTime) {
      await keep();
      return "more";
    }
    if (!(error instanceof PodcastError)) console.error("Podcast job failed", error);
    await save({
      status: "failed",
      state,
      progress: "",
      error:
        error instanceof PodcastError ? error.message : "Something went wrong. Tap Try again.",
      resume_at: null,
    }).catch((failure) => {
      if (!(failure instanceof LeaseLost)) throw failure;
    });
    return "finished";
  }
}

const UPLOAD_GONE =
  "Google no longer has the uploaded file (it keeps files for 48 hours). Upload it again.";

const PARTIAL =
  "Only a preview or summary of this could be read, so no notes were written. Upload the full PDF instead.";

function outOfRoutes(episode: Episode): string {
  if (isWritten(episode.kind)) return "Couldn’t read this. Upload it as a PDF instead.";
  const upload = episode.routes.some((route) => route.kind === "upload");
  return upload
    ? "Gemini couldn’t hear anything in that file. Check that it plays, then upload it again as MP3 or M4A."
    : "Couldn’t get the audio for this episode. Try a YouTube link for it, or upload the audio file.";
}

/** State for another go: finished parts are kept, dead ends are forgotten. */
export function stateForRetry(state: JobState, routes: Route[]): JobState {
  const fresh: JobState = { ...state, model: 0, limitWaits: 0, busyWaits: 0, notBefore: 0, copyTries: 0, problems: [] };
  if ((state.route ?? 0) >= routes.length) {
    return { route: 0 };
  }
  const again = (work: Work): Work => ({ id: work.id, notes: work.notes });
  if (state.parts) fresh.parts = state.parts.map((part) => ({ clip: part.clip, ...again(part) }));
  delete fresh.combined;
  return fresh;
}

/** Equal parts of 45 minutes at most. One part covers a short or unmeasured episode. */
export function planParts(seconds: number | null): (Clip | null)[] {
  if (!seconds || seconds <= PART_SECONDS * 1.2) return [null];
  const count = Math.ceil(seconds / PART_SECONDS);
  const length = Math.ceil(seconds / count);
  return Array.from({ length: count }, (_, index) => ({
    start: index * length,
    // The last part runs to the end, in case the episode is longer than listed.
    end: index === count - 1 ? null : (index + 1) * length,
  }));
}

function mediaTokens(media: Media, clip: Clip | null, seconds: number | null): number {
  const length = clip
    ? (clip.end ?? Math.max(seconds ?? 0, clip.start + PART_SECONDS)) - clip.start
    : (seconds ?? PART_SECONDS);
  return Math.round(length * (media.kind === "youtube" && media.layer === "transcript" ? 8 : 32));
}

/** Google resets the free daily allowance at midnight in California. */
export function nextReset(now: number): number {
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hourCycle: "h23",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  const part = Object.fromEntries(clock.formatToParts(now).map(({ type, value }) => [type, Number(value)]));
  const sinceMidnight = part.hour * 3600 + part.minute * 60 + part.second;
  // Five minutes of slack, in case the reset is a little late.
  return now + (86_400 - sinceMidnight + 300) * 1000;
}
