import { z } from "zod";
import { findEpisode } from "@/lib/podcast/find";
import { problem, problemFrom, requireOwner } from "@/lib/podcast/server";

export const maxDuration = 60;

const bodySchema = z.object({ query: z.string().trim().min(1).max(2000) });

export async function POST(request: Request) {
  const owner = await requireOwner();
  if (owner.refused) return owner.refused;
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return problem("Add a link, or the show and episode.", 400);
  try {
    return Response.json(await findEpisode(body.data.query));
  } catch (error) {
    return problemFrom(error, "Couldn’t look that up. Check your connection and try again.");
  }
}
