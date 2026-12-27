import { afterEach, describe, expect, it, vi } from "vitest";
import { AiError, type Ai, type AiAnswer, type AiRequest } from "@/lib/ai/types";
import type { Notes } from "@/lib/podcast/notes";
import {
  LeaseLost,
  nextReset,
  planParts,
  runJob,
  stateForRetry,
  type JobPatch,
  type JobRow,
} from "@/lib/podcast/run-job";
import type { Page } from "@/lib/podcast/page";
import type { Episode, NoteResult } from "@/lib/podcast/types";

const VIDEO = { kind: "youtube", videoId: "dQw4w9WgXcQ" } as const;
const FEED = { kind: "feed", url: "https://cdn.example/a.mp3" } as const;

function notes(text: string, time = "0:01:00", extra: Partial<Notes> = {}): string {
  return JSON.stringify({
    heard: true,
    focus_match: "good",
    summary: "Train hard.",
    topics: [{ title: "Sets", bullets: [{ text, time }] }],
    people: ["Andy Galpin"],
    tags: ["Strength"],
    ...extra,
  } satisfies Notes);
}

type Reply = string | AiError | ((request: AiRequest) => string | AiError);

/** Runs a job against a scripted AI, a pretend clock and a one-row database. */
function setup(options: {
  routes?: Episode["routes"];
  seconds?: number | null;
  reply: Reply;
  startError?: (request: AiRequest, count: number) => AiError | null;
  runMs?: number;
  kind?: Episode["kind"];
  page?: Page;
}) {
  let clock = Date.parse("2026-12-27T12:00:00Z");
  const requests: (AiRequest & { at: number })[] = [];
  const answers = new Map<string, AiAnswer>();
  const saved: NoteResult[] = [];
  let attempts = 0;
  const row: JobRow & JobPatch = {
    id: "job",
    status: "queued",
    episode: {
      kind: options.kind,
      title: "Build Strength",
      show: "Strength Lab",
      url: "https://example.com/e",
      publishedOn: "2026-01-05",
      seconds: options.seconds === undefined ? 1800 : options.seconds,
      description: null,
      routes: options.routes ?? [VIDEO],
    },
    focus: "sets",
    detail: "medium",
    state: {},
  };
  const ai: Ai = {
    models: ["main", "backup"],
    startUpload: async () => "https://upload.example/1",
    getFile: async () => ({ state: "ready", uri: "https://files.example/1", mimeType: "audio/mpeg" }),
    measure: async () => null,
    async start(request) {
      const error = options.startError?.(request, ++attempts);
      if (error) throw error;
      requests.push({ ...request, at: clock });
      const id = `r${requests.length}`;
      const reply = typeof options.reply === "function" ? options.reply(request) : options.reply;
      answers.set(
        id,
        reply instanceof AiError ? { status: "failed", error: reply } : { status: "done", text: reply }
      );
      return id;
    },
    check: async (id) => answers.get(id)!,
    ask: async () => "",
  };
  const run = () =>
    runJob(structuredClone(row), {
      ai,
      now: () => clock,
      sleep: async (ms) => void (clock += ms),
      deadline: clock + (options.runMs ?? 240_000),
      save: async (patch) => void Object.assign(row, structuredClone(patch)),
      saveNote: async (draft) => {
        saved.push(draft);
        row.status = "done";
      },
      findOnYoutube: async () => null,
      readPage: async () => options.page!,
    });
  return { run, row, requests, saved, clock: () => clock };
}

afterEach(() => vi.unstubAllGlobals());

const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

describe("running a podcast job", () => {
  it("makes a note from a short YouTube episode with one request", async () => {
    const job = setup({ reply: notes("Ten sets a week.") });
    expect(await job.run()).toBe("finished");
    expect(job.requests).toHaveLength(1);
    expect(job.requests[0].media).toEqual({ ...VIDEO, layer: "transcript" });
    expect(job.requests[0].prompt).toContain("focus on: sets");
    const [note] = job.saved;
    expect(note).toMatchObject({
      title: "Build Strength",
      source: { show_name: "Strength Lab", guests: ["Andy Galpin"], published_on: "2026-01-05" },
      tags: ["strength"],
    });
    expect(note.contentText).toBe("Train hard.\nSets\nTen sets a week. 1:00");
    expect(JSON.stringify(note.blocks)).toContain("watch?v=dQw4w9WgXcQ&t=60s");
  });

  it("splits three hours into parts, moves the times and combines them", async () => {
    const job = setup({
      seconds: 3 * 3600,
      reply: (request) =>
        request.media ? notes(`From ${request.clip!.start}`, "0:01:00") : notes("Combined", "1:31:00"),
    });
    await job.run();
    expect(job.requests.map((request) => request.clip)).toEqual([
      { start: 0, end: 2700 },
      { start: 2700, end: 5400 },
      { start: 5400, end: 8100 },
      { start: 8100, end: null },
      undefined,
    ]);
    const combine = job.requests[4].prompt;
    for (const time of ['"1:00"', '"46:00"', '"1:31:00"', '"2:16:00"']) expect(combine).toContain(time);
    expect(job.saved).toHaveLength(1);
  });

  it("spreads a long audio file over the minutes to stay in the free limit", async () => {
    stubDownload();
    const job = setup({
      routes: [FEED],
      seconds: 3 * 3600,
      runMs: 600_000,
      reply: notes("A point"),
    });
    await job.run();
    const [first, second, third] = job.requests.map((request) => request.at);
    expect(second).toBe(first);
    expect(third - first).toBeGreaterThanOrEqual(60_000);
    expect(job.row.status).toBe("done");
  });

  it("carries on where the last run stopped, without repeating requests", async () => {
    stubDownload();
    const job = setup({ routes: [FEED], seconds: 3 * 3600, runMs: 160_000, reply: notes("A point") });
    let runs = 1;
    // The clock is shared, so each run gets a deadline that has nearly passed.
    while ((await job.run()) === "more" && runs < 10) runs += 1;
    expect(job.row.status).toBe("done");
    expect(job.requests).toHaveLength(5);
  });

  it("moves to the sound, then the feed, when YouTube doesn't work", async () => {
    quiet();
    stubDownload();
    const job = setup({
      routes: [VIDEO, FEED],
      reply: (request) =>
        request.media?.kind === "file" ? notes("Heard it") : new AiError("rejected", "Unsupported"),
    });
    await job.run();
    expect(job.requests.map(({ media }) => (media?.kind === "youtube" ? media.layer : media?.kind))).toEqual([
      "transcript",
      "audio",
      "file",
    ]);
    // The feed's times don't line up with the video, so they aren't links.
    expect(JSON.stringify(job.saved[0].blocks)).not.toContain("youtube.com");
  });

  it("never writes a note when Gemini heard nothing", async () => {
    const job = setup({ reply: notes("Made up", "0:01:00", { heard: false }) });
    await job.run();
    expect(job.saved).toEqual([]);
    expect(job.row).toMatchObject({ status: "failed", error: expect.stringMatching(/upload the audio/) });
  });

  it("says so in the note when the episode barely covers the focus", async () => {
    const job = setup({ reply: notes("Something else", "0:01:00", { focus_match: "little" }) });
    await job.run();
    expect(job.saved[0].contentText).toMatch(/^This episode says little about .*“sets”/);
  });

  it("waits a minute when asked to slow down", async () => {
    quiet();
    const job = setup({
      reply: notes("Fine"),
      startError: (_request, count) => (count === 1 ? new AiError("minute-limit", "429") : null),
    });
    const before = job.clock();
    await job.run();
    expect(job.clock() - before).toBeGreaterThanOrEqual(60_000);
    expect(job.row.status).toBe("done");
  });

  it("uses the backup model when the main one's day is used up", async () => {
    quiet();
    const job = setup({
      reply: notes("Fine"),
      startError: (request) => (request.model === "main" ? new AiError("day-limit", "PerDay") : null),
    });
    await job.run();
    expect(job.requests[0].model).toBe("backup");
    expect(job.row.status).toBe("done");
  });

  it("waits for tomorrow when both allowances are used up, and keeps its place", async () => {
    quiet();
    const job = setup({
      reply: notes("Fine"),
      startError: () => new AiError("day-limit", "PerDay"),
    });
    await job.run();
    expect(job.row).toMatchObject({ status: "waiting", resume_at: "2026-12-28T08:05:00.000Z" });
    expect(job.row.state.parts).toHaveLength(1);
  });

  it("explains a bad key and does not retry it", async () => {
    quiet();
    const job = setup({ reply: "", startError: () => new AiError("key", "API key not valid") });
    await job.run();
    expect(job.row).toMatchObject({ status: "failed", error: expect.stringContaining("GEMINI_API_KEY") });
  });

  it("gives up on unreadable answers after three tries", async () => {
    const job = setup({ reply: "not json" });
    await job.run();
    expect(job.requests).toHaveLength(3);
    expect(job.row.status).toBe("failed");
  });

  it("stops quietly when the job was removed", async () => {
    const job = setup({ reply: notes("x") });
    const result = await runJob(job.row, {
      ai: {} as Ai,
      deadline: Infinity,
      save: async () => {
        throw new LeaseLost();
      },
      saveNote: async () => {},
      readPage: async () => {
        throw new Error("Not a page");
      },
      findOnYoutube: async () => null,
      now: () => 0,
    }).catch((error) => error);
    expect(result).toBe("finished");
  });
});

describe("studies and articles", () => {
  const PAGE = [{ kind: "page", url: "https://journal.example/a" }] as const;
  const page: Page = { kind: "text", text: "Ten sets beat five.", title: "Sets", site: null, publishedOn: null };

  it("sends the words with the request, and marks the source with the job's id", async () => {
    const job = setup({ kind: "study", routes: [...PAGE], seconds: null, page, reply: notes("Ten sets.", "") });
    await job.run();
    expect(job.requests).toHaveLength(1);
    expect(job.requests[0].media).toBeUndefined();
    expect(job.requests[0].prompt).toContain("<document>\nTen sets beat five.\n</document>");
    expect(job.saved[0].source).toMatchObject({ id: "job", source_type: "article" });
    expect(job.saved[0].contentText).toContain("Ten sets.");
  });

  it("writes nothing when only a preview could be read", async () => {
    const job = setup({
      kind: "article",
      routes: [...PAGE],
      seconds: null,
      page,
      reply: notes("Teaser.", "", { complete: false }),
    });
    await job.run();
    expect(job.saved).toHaveLength(0);
    expect(job.row).toMatchObject({ status: "failed", error: expect.stringContaining("preview") });
  });
});

describe("helpers", () => {
  it("plans parts that cover the whole episode", () => {
    expect(planParts(null)).toEqual([null]);
    expect(planParts(3000)).toEqual([null]);
    expect(planParts(5400)).toEqual([
      { start: 0, end: 2700 },
      { start: 2700, end: null },
    ]);
  });

  it("knows when Google's day starts, in winter and summer", () => {
    const at = (iso: string) => new Date(nextReset(Date.parse(iso))).toISOString();
    expect(at("2026-12-27T07:00:00Z")).toBe("2026-12-27T08:05:00.000Z");
    expect(at("2026-07-01T12:00:00Z")).toBe("2026-07-02T07:05:00.000Z");
  });

  it("keeps finished parts on a retry, unless every route failed", () => {
    const parts = [{ clip: null, tries: 3 }];
    expect(stateForRetry({ route: 0, parts }, [VIDEO]).parts).toEqual([{ clip: null }]);
    expect(stateForRetry({ route: 1, parts }, [VIDEO])).toEqual({ route: 0 });
  });
});

/** The show's server, and Google taking the bytes. */
function stubDownload() {
  vi.stubGlobal("fetch", async (url: string) =>
    url.startsWith("https://cdn.example")
      ? new Response(new Uint8Array(1000), { headers: { "content-type": "audio/mpeg" } })
      : new Response(null, { status: 200 })
  );
}
