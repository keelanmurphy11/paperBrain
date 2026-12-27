import { createGemini } from "@/lib/ai/gemini";
import { NO_KEY, problem, problemFrom, requireOwner, runInBackground } from "@/lib/podcast/server";
import { JOB_COLUMNS, newJobSchema } from "@/lib/podcast/types";

export const maxDuration = 300;

export async function POST(request: Request) {
  const owner = await requireOwner();
  if (owner.refused) return owner.refused;
  const ai = createGemini();
  if (!ai) return problem(NO_KEY, 503);
  const body = newJobSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return problem("Something in the form isn’t right. Check it and try again.", 400);

  const { episode, focus, detail, folderId } = body.data;
  const { data, error } = await owner.supabase
    .from("podcast_jobs")
    .insert({ episode, focus, detail, folder_id: folderId, progress: "Starting" })
    .select(JOB_COLUMNS)
    .single();
  if (error) return problemFrom(error, "Couldn’t save the request. Try again.");

  runInBackground(request, owner.supabase, ai, data.id as string);
  return Response.json(data, { status: 201 });
}
