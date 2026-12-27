import {
  GoogleGenAI,
  VideoMetadataContentLayer,
  type Interactions,
} from "@google/genai";
import {
  AiError,
  type Ai,
  type AiErrorKind,
  type AiRequest,
  type Clip,
  type Media,
} from "@/lib/ai/types";

/** The second model has a much larger free daily allowance. */
const MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];
const UPLOAD_URL = "https://generativelanguage.googleapis.com/upload/v1beta/files";
const AUDIO_TOKENS_PER_SECOND = 32;

type Content =
  | Interactions.AudioContent
  | Interactions.VideoContent
  | Interactions.DocumentContent;

/** Null when GEMINI_API_KEY is not set. */
export function createGemini(): Ai | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  const client = new GoogleGenAI({ apiKey });

  return {
    models: MODELS,

    async startUpload({ name, mimeType, size, origin }) {
      const response = await fetch(UPLOAD_URL, {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "Content-Type": "application/json",
          "X-Goog-Upload-Protocol": "resumable",
          "X-Goog-Upload-Command": "start",
          "X-Goog-Upload-Header-Content-Type": mimeType,
          ...(size ? { "X-Goog-Upload-Header-Content-Length": String(size) } : {}),
          // Google ties a browser upload to the site that asked for it.
          ...(origin ? { Origin: origin } : {}),
        },
        body: JSON.stringify({ file: { name } }),
      }).catch((error) => {
        throw toAiError(error);
      });
      const uploadUrl = response.headers.get("x-goog-upload-url");
      if (!response.ok || !uploadUrl) {
        throw toAiError({
          status: response.status,
          message: (await response.text()).slice(0, 500),
        });
      }
      return uploadUrl;
    },

    async getFile(name) {
      const file = await client.files.get({ name }).catch((error) => {
        throw toAiError(error);
      });
      return {
        state:
          file.state === "ACTIVE"
            ? "ready"
            : file.state === "FAILED"
              ? "failed"
              : "processing",
        uri: file.uri ?? "",
        mimeType: file.mimeType ?? "audio/mpeg",
      };
    },

    async measure(media) {
      // Audio always costs the same per second, so the token count gives the length.
      try {
        const { totalTokens } = await client.models.countTokens({
          model: MODELS[0],
          contents: [
            {
              role: "user",
              parts: [
                media.kind === "youtube"
                  ? {
                      fileData: { fileUri: youtubeUrl(media.videoId) },
                      videoMetadata: { contentLayers: [VideoMetadataContentLayer.AUDIO] },
                    }
                  : { fileData: { fileUri: media.uri, mimeType: media.mimeType } },
              ],
            },
          ],
        });
        return totalTokens
          ? Math.round(totalTokens / AUDIO_TOKENS_PER_SECOND)
          : null;
      } catch {
        return null;
      }
    },

    async start(request) {
      // No automatic retries: the job retries, and it knows the free limits.
      const interaction = await client.interactions
        .create(
          {
            model: request.model,
            system_instruction: request.instructions,
            input: input(request),
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: request.schema,
            },
            generation_config: { thinking_level: "low" },
            background: true,
            store: true,
          },
          { maxRetries: 0 }
        )
        .catch((error: unknown) => {
          throw toAiError(error);
        });
      return interaction.id;
    },

    async ask(request, timeoutMs) {
      const interaction = await client.interactions
        .create(
          {
            model: request.model,
            system_instruction: request.instructions,
            input: input(request),
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: request.schema,
            },
            generation_config: { thinking_level: "low" },
            store: false,
          },
          { maxRetries: 0, timeout: timeoutMs }
        )
        .catch((error: unknown) => {
          throw toAiError(error);
        });
      if (interaction.status !== "completed") {
        throw toAiError({ message: `The request ended as ${interaction.status}` });
      }
      return interaction.output_text ?? "";
    },

    async check(id) {
      const interaction = await client.interactions
        .get(id)
        .catch((error: unknown) => {
          throw toAiError(error);
        });
      switch (interaction.status) {
        case "completed":
          return { status: "done", text: interaction.output_text ?? "" };
        case "in_progress":
        case "queued":
          return { status: "working" };
        default: {
          const problem = interaction.errors?.[0];
          return {
            status: "failed",
            error: toAiError({
              message:
                [problem?.code, problem?.message].filter(Boolean).join(": ") ||
                `The request ended as ${interaction.status}`,
            }),
          };
        }
      }
    },
  };
}

function youtubeUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

function input(request: AiRequest) {
  const text = { type: "text" as const, text: request.prompt };
  return request.media ? [mediaContent(request.media, request.clip), text] : [text];
}

function mediaContent(media: Media, clip?: Clip): Content {
  const offsets = clip
    ? {
        start_offset: `${clip.start}s`,
        ...(clip.end === null ? {} : { end_offset: `${clip.end}s` }),
      }
    : {};
  if (media.kind === "youtube") {
    // Pictures add nothing for a podcast and cost most of the allowance.
    return {
      type: "video",
      uri: youtubeUrl(media.videoId),
      processing: { type: "static", content_layers: [media.layer], ...offsets },
    };
  }
  if (media.mimeType === "application/pdf") {
    return { type: "document", uri: media.uri, mime_type: media.mimeType };
  }
  if (media.mimeType.startsWith("video/")) {
    return {
      type: "video",
      uri: media.uri,
      mime_type: media.mimeType,
      processing: { type: "static", content_layers: ["audio"], ...offsets },
    };
  }
  return {
    type: "audio",
    uri: media.uri,
    mime_type: media.mimeType,
    ...(clip ? { processing: { type: "static", ...offsets } } : {}),
  };
}

export function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  const { status, statusCode, message } = (error ?? {}) as {
    status?: unknown;
    statusCode?: unknown;
    message?: unknown;
  };
  const text = typeof message === "string" ? message : String(error);
  const code = [status, statusCode].find((value) => typeof value === "number");
  return new AiError(errorKind(code as number | undefined, text), text.slice(0, 500));
}

function errorKind(code: number | undefined, text: string): AiErrorKind {
  if (code === 401 || /api[ _]key|unregistered callers|project has been/i.test(text)) {
    return "key";
  }
  // A 403 is also how Gemini reports an expired file or a private video.
  if (code === 403) return /\bfiles?\b/i.test(text) ? "missing" : "rejected";
  if (code === 429 || /RESOURCE_EXHAUSTED|quota|rate.?limit|too_many_requests/i.test(text)) {
    return /per ?day|PerDay|daily/i.test(text) ? "day-limit" : "minute-limit";
  }
  if (code === 404) return "missing";
  if (code && code >= 400 && code < 500) return "rejected";
  if (/INVALID_ARGUMENT|invalid_request|PERMISSION_DENIED|unsupported/i.test(text)) {
    return "rejected";
  }
  return "busy";
}
