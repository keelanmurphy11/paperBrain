import { z } from "zod";
import { withAppleRelay } from "@/lib/podcast/apple";
import { findEpisode } from "@/lib/podcast/find";
import { problem, problemFrom, requireOwner } from "@/lib/podcast/server";
import { appleAnswersSchema } from "@/lib/podcast/types";

export const maxDuration = 60;

const bodySchema = z.object({
  query: z.string().trim().min(1).max(2000),
  apple: appleAnswersSchema.default({}),
});

export async function POST(request: Request) {
  const owner = await requireOwner();
  if (owner.refused) return owner.refused;
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return problem("Add a link, or the show and episode.", 400);
  try {
    const { query, apple } = body.data;
    return Response.json(await withAppleRelay(apple, () => findEpisode(query)));
  } catch (error) {
    return problemFrom(error, "Couldn’t look that up. Check your connection and try again.");
  }
}
