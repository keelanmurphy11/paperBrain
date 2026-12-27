import { z } from "zod";

/** A place the episode can be heard, in the order they will be tried. */
export const routeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("youtube"), videoId: z.string().regex(/^[\w-]{11}$/) }),
  z.object({ kind: z.literal("feed"), url: z.url() }),
  z.object({
    kind: z.literal("upload"),
    fileName: z.string().regex(/^files\/[a-z0-9-]{1,40}$/),
  }),
]);
export type Route = z.infer<typeof routeSchema>;

export const episodeSchema = z.object({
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
export type Episode = z.infer<typeof episodeSchema>;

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
  folderId: z.uuid().nullable(),
});
export type NewJob = z.infer<typeof newJobSchema>;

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
  created_at: string;
  updated_at: string;
};

export const JOB_COLUMNS =
  "id, status, episode, focus, detail, progress, error, resume_at, lease_until, note_id, created_at, updated_at";

/** Shown to the person as it is. Say what happened and what to do next. */
export class PodcastError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PodcastError";
  }
}
