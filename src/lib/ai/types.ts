/**
 * The one interface the podcast agent uses to talk to an AI. Gemini implements
 * it in gemini.ts. Another provider can be added beside it.
 */

export type Media =
  | { kind: "file"; uri: string; mimeType: string }
  | { kind: "youtube"; videoId: string; layer: "transcript" | "audio" };

/** Part of a recording, in seconds. No end means "to the end". */
export type Clip = { start: number; end: number | null };

export type AiFile = {
  state: "processing" | "ready" | "failed";
  uri: string;
  mimeType: string;
};

export type AiRequest = {
  model: string;
  instructions: string;
  prompt: string;
  /** JSON schema the answer must follow. */
  schema: Record<string, unknown>;
  media?: Media;
  clip?: Clip;
};

export type AiAnswer =
  | { status: "working" }
  | { status: "done"; text: string }
  | { status: "failed"; error: AiError };

export type AiErrorKind =
  /** Too much in the last minute. Works again shortly. */
  | "minute-limit"
  /** Today's free allowance is used up. */
  | "day-limit"
  /** The service is overloaded or unreachable. */
  | "busy"
  /** The key is missing, wrong or not allowed. */
  | "key"
  /** The model, file or earlier request no longer exists. */
  | "missing"
  /** This request can't work as it is, for example a private video. */
  | "rejected";

export class AiError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string
  ) {
    super(message);
    this.name = "AiError";
  }
}

export interface Ai {
  /** Tried in order when one runs out or is overloaded. */
  models: string[];
  /**
   * Open an upload and return the address to send the bytes to. The address
   * works without the key, so it can be handed to the browser.
   */
  startUpload(file: {
    name: string;
    mimeType: string;
    size: number | null;
    /** The page that will send the bytes, when a browser does it. */
    origin?: string;
  }): Promise<string>;
  getFile(name: string): Promise<AiFile>;
  /** Length of a recording in seconds, or null when it can't be told. */
  measure(media: Media): Promise<number | null>;
  /** Start a request that keeps running without us. Returns its id. */
  start(request: AiRequest): Promise<string>;
  check(id: string): Promise<AiAnswer>;
  /**
   * Ask about private text and wait for the answer. Google is told not to keep
   * the request, unlike `start`, which only works with stored requests.
   */
  ask(request: AiRequest, timeoutMs: number): Promise<string>;
}
