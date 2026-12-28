import { z } from "zod";
import { withAppleRelay } from "@/lib/podcast/apple";
import { findEpisode, findVideo } from "@/lib/podcast/find";
import { findUrl } from "@/lib/podcast/links";
import { findWritten } from "@/lib/podcast/page";
import { problem, problemFrom, requireOwner } from "@/lib/podcast/server";
import { appleAnswersSchema, isWritten, SOURCE_KINDS } from "@/lib/podcast/types";

export const maxDuration = 60;

const bodySchema = z.object({
  query: z.string().trim().min(1).max(2000),
  kind: z.enum(SOURCE_KINDS).default("podcast"),
  apple: appleAnswersSchema.default({}),
});

export async function POST(request: Request) {
  const owner = await requireOwner();
  if (owner.refused) return owner.refused;
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return problem("Add a link, or the show and episode.", 400);
  try {
    const { query, apple, kind } = body.data;
    if (isWritten(kind)) {
      const url = findUrl(query);
      if (!url) return problem(`Paste the link to the ${kind}, or upload its PDF.`, 400);
      return Response.json({ certain: true, episodes: [await findWritten(url, kind)] });
    }
    const found = await withAppleRelay(apple, () => (kind === "video" ? findVideo(query) : findEpisode(query)));
    return Response.json(
      "episodes" in found
        ? { ...found, episodes: found.episodes.map((episode) => ({ ...episode, kind })) }
        : found
    );
  } catch (error) {
    return problemFrom(error, "Couldn’t look that up. Check your connection and try again.");
  }
}
