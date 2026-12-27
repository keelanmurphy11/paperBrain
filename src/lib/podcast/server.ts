import { after } from "next/server";
import type { Ai } from "@/lib/ai/types";
import { LeaseLost, runJob, type JobPatch, type JobRow } from "@/lib/podcast/run-job";
import { PodcastError } from "@/lib/podcast/types";
import { findOnYoutube } from "@/lib/podcast/youtube";
import { createClient } from "@/lib/supabase/server";

/*
 * Vercel's free plan stops any request after 300 seconds. A run stops itself
 * well before that and asks for a new one. If that chain ever breaks, opening
 * the podcast page picks the job up again.
 */
const RUN_MS = 240_000;
/** Renewed on every save. After this long without one, the run is taken as dead. */
const LEASE_MS = 120_000;
/** Vercel blocks a site that keeps calling itself. */
const MAX_HOPS = 8;
/** A new run needs a sign-in that stays valid until it ends. */
const SIGN_IN_MARGIN_MS = 6 * 60_000;

export const NO_KEY =
  "Podcast notes need a Gemini key. Add GEMINI_API_KEY in Vercel and redeploy.";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The signed-in owner's database client, or a response to send back instead. */
export async function requireOwner(
  refusal = "Only the owner of this app can add podcasts."
): Promise<
  { supabase: Supabase; refused?: undefined } | { refused: Response }
> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("is_app_owner");
  if (error) {
    console.error("Checking the owner failed", error);
    return { refused: problem("Couldn’t check your account. Try again.", 500) };
  }
  if (data !== true) {
    return { refused: problem(refusal, 403) };
  }
  return { supabase };
}

export function problem(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

export function problemFrom(error: unknown, fallback: string): Response {
  if (error instanceof PodcastError) return problem(error.message, 422);
  console.error(fallback, error);
  return problem(fallback, 502);
}

/** Work on the job after the response has gone, whether or not the app stays open. */
export function runInBackground(request: Request, supabase: Supabase, ai: Ai, jobId: string) {
  const hop = Number(request.headers.get("x-podcast-hop") ?? 0);
  const cookie = request.headers.get("cookie") ?? "";
  const next = new URL(`/api/podcast/jobs/${jobId}/run`, request.url);

  after(async () => {
    const result = await work(supabase, ai, jobId);
    if (result !== "more" || hop >= MAX_HOPS || !(await staysSignedIn(supabase))) return;
    const response = await fetch(next, {
      method: "POST",
      headers: { cookie, "x-podcast-hop": String(hop + 1) },
      redirect: "manual",
    }).catch((error) => error as Error);
    if (response instanceof Error || !response.ok) {
      console.error("Couldn’t start the next podcast run", response);
    }
  });
}

/**
 * The next run reuses this sign-in. If it expired on the way, the server would
 * renew it behind the phone's back and could sign the phone out.
 */
async function staysSignedIn(supabase: Supabase): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return (data.session?.expires_at ?? 0) * 1000 - Date.now() > SIGN_IN_MARGIN_MS;
}

async function work(supabase: Supabase, ai: Ai, jobId: string): Promise<"finished" | "more"> {
  const leaseId = crypto.randomUUID();
  const started = Date.now();
  const leaseEnd = () => new Date(Date.now() + LEASE_MS).toISOString();
  const jobs = () => supabase.from("podcast_jobs");

  // Only one run at a time: this matches nothing while another holds the lease.
  const { data, error } = await jobs()
    .update({ status: "working", lease_id: leaseId, lease_until: leaseEnd() })
    .eq("id", jobId)
    .in("status", ["queued", "working", "waiting"])
    .or(`lease_until.is.null,lease_until.lt."${new Date().toISOString()}"`)
    .select("id, status, episode, focus, detail, state")
    .maybeSingle();
  if (error) {
    console.error("Couldn’t pick up the podcast job", error);
    return "finished";
  }
  if (!data) return "finished";

  const release = { lease_id: null, lease_until: null };
  const save = async (patch: JobPatch) => {
    const over = patch.status !== undefined && patch.status !== "working";
    const { data: saved, error: failure } = await jobs()
      .update({ ...patch, ...(over ? release : { lease_until: leaseEnd() }) })
      .eq("id", jobId)
      .eq("lease_id", leaseId)
      .select("id");
    if (failure) throw failure;
    if (!saved.length) throw new LeaseLost();
  };

  try {
    return await runJob(data as JobRow, {
      ai,
      save,
      findOnYoutube,
      deadline: started + RUN_MS,
      async saveNote(draft) {
        await save({ progress: "Saving the note" });
        const { error: failure } = await supabase.rpc("save_podcast_note", {
          p_job_id: jobId,
          p_title: draft.title,
          p_content: draft.content,
          p_content_text: draft.contentText,
          p_source: draft.source,
          p_tags: draft.tags,
        });
        if (failure) throw failure;
      },
    });
  } catch (failure) {
    // Even saving the failure failed. The lease runs out and the app retries.
    console.error("Podcast run stopped", failure);
    return "finished";
  } finally {
    await jobs().update(release).eq("id", jobId).eq("lease_id", leaseId);
  }
}


