import { safeFetch } from "@/lib/podcast/safe-fetch";

/** Google wants chunks in multiples of 256 KB. */
const CHUNK = 8 * 1024 * 1024;
const MAX_SIZE = 2 * 1024 * 1024 * 1024;

const TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/m4a",
  mp4: "video/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  opus: "audio/opus",
  wav: "audio/wav",
  flac: "audio/flac",
  pdf: "application/pdf",
};

/** The audio type for Gemini, from what the server says or else the file name. */
export function audioType(declared: string | null, fileName: string): string | null {
  const type = (declared ?? "").split(";")[0].trim().toLowerCase();
  if (type === "audio/x-m4a" || type === "audio/mp4") return "audio/m4a";
  if (type === "audio/mp3" || type === "audio/x-mp3") return "audio/mpeg";
  if (type === "audio/x-wav" || type === "audio/wave") return "audio/wav";
  if (type === "application/pdf") return type;
  if (type.startsWith("audio/") || type.startsWith("video/")) return type;
  return TYPES[fileName.split(".").pop()?.toLowerCase() ?? ""] ?? null;
}

/**
 * Copy an episode from the show's server to Google without holding it all in
 * memory. `onProgress` runs after every chunk and may throw to stop.
 */
export async function copyAudio(options: {
  url: string;
  signal: AbortSignal;
  openUpload: (file: { mimeType: string; size: number | null }) => Promise<string>;
  onProgress: (sent: number, size: number | null) => Promise<void>;
}): Promise<void> {
  const { url, signal, openUpload, onProgress } = options;
  const response = await safeFetch(url, {
    signal,
    headers: { "Accept-Encoding": "identity" },
  });
  if (!response.ok || !response.body) throw new Error(`The show’s server answered ${response.status}`);
  const mimeType = audioType(response.headers.get("content-type"), new URL(url).pathname);
  if (!mimeType) throw new Error("The show’s link isn’t an audio file");
  const size = Number(response.headers.get("content-length")) || null;
  if (size && size > MAX_SIZE) throw new Error("The audio file is over 2 GB");

  const uploadUrl = await openUpload({ mimeType, size });
  let waiting: Uint8Array[] = [];
  let waitingSize = 0;
  let sent = 0;

  const send = async (body: Uint8Array<ArrayBuffer>, last: boolean) => {
    const result = await fetch(uploadUrl, {
      method: "POST",
      signal,
      headers: {
        "X-Goog-Upload-Offset": String(sent),
        "X-Goog-Upload-Command": last ? "upload, finalize" : "upload",
      },
      body,
    });
    if (!result.ok) throw new Error(`Google refused the audio (${result.status})`);
    await result.body?.cancel();
    sent += body.byteLength;
    if (sent > MAX_SIZE) throw new Error("The audio file is over 2 GB");
    await onProgress(sent, size);
  };

  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    waiting.push(chunk);
    waitingSize += chunk.byteLength;
    if (waitingSize > CHUNK) {
      const joined = join(waiting, waitingSize);
      const whole = Math.floor((joined.byteLength - 1) / CHUNK) * CHUNK;
      for (let at = 0; at < whole; at += CHUNK) await send(joined.slice(at, at + CHUNK), false);
      waiting = [joined.slice(whole)];
      waitingSize = joined.byteLength - whole;
    }
  }
  if (!sent && !waitingSize) throw new Error("The show’s server sent an empty file");
  if (size && sent + waitingSize < size) throw new Error("The download stopped early");
  await send(join(waiting, waitingSize), true);
}

function join(chunks: Uint8Array[], size: number): Uint8Array<ArrayBuffer> {
  const joined = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    joined.set(chunk, at);
    at += chunk.byteLength;
  }
  return joined;
}
