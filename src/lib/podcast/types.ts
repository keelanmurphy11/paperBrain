import { z } from "zod";
import type { Json } from "@/types";

/** A place the episode can be heard, in the order they will be tried. */
export const routeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("youtube"), videoId: z.string().regex(/^[\w-]{11}$/) }),
  z.object({ kind: z.literal("feed"), url: z.url() }),
  z.object({
    kind: z.literal("upload"),
    fileName: z.string().regex(/^files\/[a-z0-9-]{1,40}$/),
  }),
  /** A study or article read from its web page or PDF link. */
  z.object({ kind: z.literal("page"), url: z.url({ protocol: /^https?$/ }) }),
]);
export type Route = z.infer<typeof routeSchema>;

export const SOURCE_KINDS = ["podcast", "video", "study", "article"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export function isWritten(kind: SourceKind = "podcast"): boolean {
  return kind === "study" || kind === "article";
}

/** What is being summarised: an episode, a video, a study or an article. */
export const episodeSchema = z.object({
  kind: z.enum(SOURCE_KINDS).default("podcast"),
  title: z.string().trim().min(1).max(500),
  show: z.string().max(300).nullable(),
  /** The page to open from the note. */
  url: z.url({ protocol: /^https?$/ }),
  publishedOn: z.iso.date().nullable(),
  seconds: z.number().positive().nullable(),
  /** The show's own description. Helps the AI spell names correctly. */
  description: z.string().max(2000).nullable(),
  routes: z.array(routeSchema).min(1).max(4),
});
/** Older saved jobs and the podcast finder leave out the kind: a podcast. */
export type Episode = z.input<typeof episodeSchema>;

export type FindResult = {
  /** True when the first episode is the one asked for beyond doubt. */
  certain: boolean;
  episodes: Episode[];
  /** What to do next when nothing, or nothing playable, was found. */
  message?: string;
};

/** The fields the app uses from Apple's podcast directory. */
export const appleItemSchema = z.object({
  wrapperType: z.string().optional(),
  kind: z.string().optional(),
  trackId: z.number().optional(),
  trackName: z.string().optional(),
  collectionId: z.number().optional(),
  collectionName: z.string().optional(),
  feedUrl: z.string().optional(),
  trackViewUrl: z.string().optional(),
  episodeUrl: z.string().optional(),
  trackTimeMillis: z.number().optional(),
  releaseDate: z.string().optional(),
  description: z.string().optional(),
});
export type AppleItem = z.infer<typeof appleItemSchema>;
/** Apple's answers by address. Null when the browser couldn't get one either. */
export const appleAnswersSchema = z.record(z.string(), z.array(appleItemSchema).nullable());
export type AppleAnswers = z.infer<typeof appleAnswersSchema>;

/** Apple refused the server, so the browser should ask these addresses. */
export type NeedsApple = { askApple: string[] };

export const DETAILS = ["short", "medium", "detailed"] as const;
export type Detail = (typeof DETAILS)[number];

export const newJobSchema = z.object({
  episode: episodeSchema,
  focus: z.string().trim().max(1000),
  detail: z.enum(DETAILS),
  /** The note the result is added to. */
  noteId: z.uuid(),
});
export type NewJob = z.input<typeof newJobSchema>;

export type JobStatus = "queued" | "working" | "waiting" | "done" | "failed";

/** What the app shows about a job. */
export type PodcastJob = {
  id: string;
  status: JobStatus;
  episode: Episode;
  focus: string;
  detail: Detail;
  progress: string;
  error: string | null;
  resume_at: string | null;
  lease_until: string | null;
  note_id: string | null;
  /** Finished notes that haven't been added to the note yet. */
  result: NoteResult | null;
  created_at: string;
  updated_at: string;
};

export const JOB_COLUMNS =
  "id, status, episode, focus, detail, progress, error, resume_at, lease_until, note_id, result:state->result, created_at, updated_at";

/** What gets added to the end of a note. */
export type NoteResult = {
  /** Used if the note has no title yet. */
  title: string;
  blocks: Json[];
  contentText: string;
  source: {
    /** Also marks the source in the note, so it is never added twice. */
    id: string;
    url: string;
    title: string;
    source_type: "podcast" | "video" | "article";
    show_name: string | null;
    episode_title: string;
    guests: string[];
    published_on: string | null;
  };
  tags: string[];
  /** What each part of a recording gave, kept to check that all of it was heard. */
  heard: { from: number; bullets: number; first: string; last: string }[];
};

/** Shown to the person as it is. Say what happened and what to do next. */
export class PodcastError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PodcastError";
  }
}
