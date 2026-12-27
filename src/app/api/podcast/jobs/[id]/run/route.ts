import { z } from "zod";
import { createGemini } from "@/lib/ai/gemini";
import { stateForRetry, type JobRow } from "@/lib/podcast/run-job";
import { NO_KEY, problem, problemFrom, requireOwner, runInBackground } from "@/lib/podcast/server";

export const maxDuration = 300;

/** Carry on with a job. With ?retry=1, give a failed one another go. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return problem("No such podcast.", 404);
  const owner = await requireOwner();
  if (owner.refused) return owner.refused;
  const ai = createGemini();
  if (!ai) return problem(NO_KEY, 503);

  if (new URL(request.url).searchParams.has("retry")) {
    const jobs = () => owner.supabase.from("podcast_jobs");
    const { data, error } = await jobs().select("*").eq("id", id.data).maybeSingle();
    if (error) return problemFrom(error, "Couldn’t open that podcast. Try again.");
    if (!data) return problem("No such podcast.", 404);
    const job = data as JobRow;
    if (job.status === "failed") {
      const { error: failure } = await jobs()
        .update({
          status: "queued",
          error: null,
          progress: "Starting again",
          state: stateForRetry(job.state, job.episode.routes),
        })
        .eq("id", id.data)
        .eq("status", "failed");
      if (failure) return problemFrom(failure, "Couldn’t start it again. Try once more.");
    }
  }

  runInBackground(request, owner.supabase, ai, id.data);
  return Response.json({ ok: true }, { status: 202 });
}
