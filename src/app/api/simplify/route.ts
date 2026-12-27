import { createGemini } from "@/lib/ai/gemini";
import { AiError, type AiErrorKind } from "@/lib/ai/types";
import { problem, requireOwner } from "@/lib/podcast/server";
import {
  readSimplified,
  simplifiedJsonSchema,
  SIMPLIFY_INSTRUCTIONS,
  simplifyPrompt,
  simplifyRequestSchema,
} from "@/lib/review/simplify";

export const maxDuration = 120;

/** Leaves time to answer before Vercel stops the request. */
const TIME_LIMIT_MS = 110_000;

const MESSAGES: Record<AiErrorKind, string> = {
  key: "Gemini didn’t accept the key. Check GEMINI_API_KEY in Vercel and redeploy.",
  "minute-limit": "Gemini’s free limit for this minute is used up. Try again in a minute.",
  "day-limit": "Today’s free Gemini allowance for simplifying is used up. Try again tomorrow.",
  busy: "Gemini is overloaded or slow right now. Try again in a while.",
  missing: "Gemini couldn’t simplify this note. Try again later.",
  rejected: "Gemini couldn’t simplify this note.",
};

export async function POST(request: Request) {
  const owner = await requireOwner("Only the owner of this app can simplify notes.");
  if (owner.refused) return owner.refused;
  const ai = createGemini();
  if (!ai) {
    return problem("Simplify needs a Gemini key. Add GEMINI_API_KEY in Vercel and redeploy.", 503);
  }
  const body = simplifyRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return problem("This note is too long to simplify in one go.", 400);

  const deadline = Date.now() + TIME_LIMIT_MS;
  try {
    // A second try, because an answer can come back unreadable
    for (let attempt = 0; attempt < 2 && deadline - Date.now() > 30_000; attempt++) {
      const answer = readSimplified(
        await ai.ask(
          {
            // Only ever the last model. Podcasts need the few requests the first one allows.
            model: ai.models.at(-1)!,
            instructions: SIMPLIFY_INSTRUCTIONS,
            prompt: simplifyPrompt(body.data),
            schema: simplifiedJsonSchema,
          },
          deadline - Date.now()
        )
      );
      if (answer) return Response.json(answer);
    }
    return problem("Gemini’s answer was unreadable. Try again.", 502);
  } catch (error) {
    const { kind, message } = error instanceof AiError ? error : new AiError("busy", String(error));
    console.error(`Simplify: ${kind}: ${message}`);
    return problem(MESSAGES[kind], 502);
  }
}
