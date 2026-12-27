import { z } from "zod";
import { createGemini } from "@/lib/ai/gemini";
import { AiError } from "@/lib/ai/types";
import { NO_KEY, problem, problemFrom, requireOwner } from "@/lib/podcast/server";
import { audioType } from "@/lib/podcast/transfer";

const bodySchema = z.object({
  name: z.string().max(500),
  type: z.string().max(100),
  size: z.number().int().positive(),
});

/** Open an upload straight from the phone to Google. The key stays here. */
export async function POST(request: Request) {
  const owner = await requireOwner();
  if (owner.refused) return owner.refused;
  const ai = createGemini();
  if (!ai) return problem(NO_KEY, 503);
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return problem("Choose a file.", 400);
  const mimeType = audioType(body.data.type, body.data.name);
  if (!mimeType) return problem("That file type can’t be used. Use MP3, M4A or PDF.", 400);
  if (mimeType === "application/pdf" && body.data.size > 50 * 1024 ** 2) {
    return problem("That PDF is over Gemini’s 50 MB limit.", 400);
  }
  if (body.data.size > 2 * 1024 ** 3) return problem("That file is over Google’s 2 GB limit.", 400);

  const fileName = `files/pb-${crypto.randomUUID()}`;
  try {
    const uploadUrl = await ai.startUpload({
      name: fileName,
      mimeType,
      size: body.data.size,
      origin: request.headers.get("origin") ?? undefined,
    });
    return Response.json({ uploadUrl, fileName });
  } catch (error) {
    if (error instanceof AiError && error.kind === "key") {
      return problem("Gemini didn’t accept the key. Check GEMINI_API_KEY in Vercel.", 502);
    }
    return problemFrom(error, "Google didn’t accept the upload. Try again in a minute.");
  }
}
