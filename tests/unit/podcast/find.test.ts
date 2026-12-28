import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withAppleRelay } from "@/lib/podcast/apple";
import { findEpisode, findVideo } from "@/lib/podcast/find";

/** Hosts this app may ask, answered from memory. Anything else fails the test. */
type Answer = object | string | number;
let web: { match: (url: URL) => boolean; answer: Answer }[];

const FEED = "https://feeds.example/strength";
const apple = (id: number, title: string, extra = {}) => ({
  wrapperType: "podcastEpisode",
  trackId: id,
  collectionId: 9,
  trackName: title,
  collectionName: "Strength Lab",
  feedUrl: FEED,
  trackViewUrl: `https://podcasts.apple.com/us/podcast/x/id1?i=${id}`,
  episodeUrl: `https://cdn.example/${id}.mp3`,
  trackTimeMillis: 3_600_000,
  releaseDate: "2026-01-05T08:00:00Z",
  ...extra,
});
const show = { kind: "podcast", collectionId: 9, collectionName: "Strength Lab", feedUrl: FEED };
const item = (title: string, day: number, number?: number) =>
  `<item><title>${title}</title><pubDate>${day} Jan 2026 08:00:00 GMT</pubDate>
   ${number ? `<itunes:episode>${number}</itunes:episode>` : ""}
   <enclosure url="https://cdn.example/feed-${day}.mp3"/></item>`;
const feed = `<rss><channel><title>Strength Lab</title>
  ${item("Layne Norton: Protein", 3, 122)}${item("Building Muscle", 9, 123)}${item("Sleep", 2)}</channel></rss>`;

const on = (pattern: string, answer: Answer) =>
  web.push({ match: (url) => decodeURIComponent(url.href).replace(/\+/g, " ").includes(pattern), answer });

beforeEach(() => {
  web = [];
  vi.stubGlobal("fetch", async (input: string) => {
    const hit = web.find(({ match }) => match(new URL(input)));
    if (!hit) throw new Error(`Unexpected request: ${input}`);
    if (typeof hit.answer === "number") return new Response(null, { status: hit.answer });
    return new Response(typeof hit.answer === "string" ? hit.answer : JSON.stringify(hit.answer));
  });
  vi.stubEnv("YOUTUBE_API_KEY", "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const noEpisodes = () => on("entity=podcastEpisode", { results: [] });

describe("finding an episode", () => {
  it("finds a show with an episode number", async () => {
    noEpisodes();
    on("entity=podcast", { results: [show] });
    on(FEED, feed);
    const found = await findEpisode("Strength Lab 123");
    expect(found.certain).toBe(true);
    expect(found.episodes[0].title).toBe("Building Muscle");
  });

  it("finds the latest episode by date", async () => {
    noEpisodes();
    on("entity=podcast", { results: [show] });
    on(FEED, feed);
    const found = await findEpisode("latest episode of strength lab");
    expect(found).toMatchObject({ certain: true, episodes: [{ title: "Building Muscle" }] });
  });

  it("uses Apple's list when the show's feed is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    on("lookup?id=9", { results: [show, apple(7, "#123: Grip"), apple(8, "#122: Sleep")] });
    noEpisodes();
    on("entity=podcast", { results: [show] });
    on(FEED, 500);
    const found = await findEpisode("Strength Lab 123");
    expect(found).toMatchObject({ certain: true, episodes: [{ title: "#123: Grip" }] });
  });

  it("says when the number isn't there", async () => {
    noEpisodes();
    on("entity=podcast", { results: [show] });
    on(FEED, feed);
    const found = await findEpisode("Strength Lab 999");
    expect(found.certain).toBe(false);
    expect(found.message).toMatch(/number 999/);
  });

  it("asks instead of guessing when the number belongs to a loosely matching show", async () => {
    noEpisodes();
    on("entity=podcast", { results: [show] });
    on(FEED, feed);
    const found = await findEpisode("Strength Podcast Weekly 123");
    expect(found.certain).toBe(false);
  });

  it("finds a show with part of an episode name", async () => {
    noEpisodes();
    on("entity=podcast", { results: [show] });
    on(FEED, feed);
    const found = await findEpisode("strength lab layne norton");
    expect(found.episodes[0].title).toBe("Layne Norton: Protein");
    expect(found.certain).toBe(true);
  });

  it("offers choices when several episodes fit", async () => {
    on("entity=podcastEpisode", { results: [apple(1, "Muscle part 1"), apple(2, "Muscle part 2")] });
    on("entity=podcast", { results: [] });
    on(FEED, feed);
    const found = await findEpisode("muscle");
    expect(found.certain).toBe(false);
    expect(found.episodes).toHaveLength(2);
  });

  it("refuses a bare number", async () => {
    await expect(findEpisode("123")).rejects.toThrow(/name of the show/);
  });

  it("follows an Apple link to the exact episode", async () => {
    on("lookup?id=1", { results: [show, apple(10, "Other"), apple(11, "Right one")] });
    const found = await findEpisode("https://podcasts.apple.com/ie/podcast/right-one/id1?i=11");
    expect(found).toMatchObject({
      certain: true,
      episodes: [{ title: "Right one", routes: [{ kind: "feed", url: "https://cdn.example/11.mp3" }] }],
    });
  });

  it("finds an old Apple episode in the feed by its name", async () => {
    on("lookup?id=1", { results: [show, apple(10, "Other")] });
    on(FEED, feed);
    const found = await findEpisode("https://podcasts.apple.com/ie/podcast/layne-norton-protein/id1?i=5");
    expect(found).toMatchObject({ certain: true, episodes: [{ title: "Layne Norton: Protein" }] });
  });

  it("finds a Spotify episode elsewhere and keeps the Spotify link", async () => {
    on("open.spotify.com/oembed", { title: "Building Muscle" });
    on("open.spotify.com/episode", '<meta property="og:description" content="Strength Lab · Episode">');
    on("entity=podcastEpisode", { results: [apple(4, "Building Muscle"), apple(5, "Sleep")] });
    const link = "https://open.spotify.com/episode/abc123";
    const found = await findEpisode(`${link}?si=x`);
    expect(found).toMatchObject({ certain: true, episodes: [{ title: "Building Muscle", url: link }] });
  });

  it("does not take another show's episode with the same name", async () => {
    on("open.spotify.com/oembed", { title: "Building Muscle" });
    on("open.spotify.com/episode", '<meta property="og:description" content="Iron Radio · Episode">');
    on("entity=podcastEpisode", { results: [apple(4, "Building Muscle")] });
    on("entity=podcast", { results: [] });
    on(FEED, feed);
    const found = await findEpisode("https://open.spotify.com/episode/abc123");
    expect(found.certain).toBe(false);
  });

  it("says what to do about a Spotify exclusive", async () => {
    on("open.spotify.com/oembed", { title: "Only Here" });
    on("open.spotify.com/episode", 404);
    noEpisodes();
    on("entity=podcast", { results: [] });
    const found = await findEpisode("https://open.spotify.com/episode/abc123");
    expect(found.episodes).toEqual([]);
    expect(found.message).toMatch(/upload the audio file/);
  });

  it("uses a YouTube link directly, with the feed as a second way in", async () => {
    on("youtube.com/oembed", { title: "Building Muscle", author_name: "Strength Lab" });
    on("entity=podcastEpisode", { results: [apple(4, "Building Muscle")] });
    const found = await findEpisode("https://youtu.be/dQw4w9WgXcQ");
    expect(found.certain).toBe(true);
    expect(found.episodes[0].routes).toEqual([
      { kind: "youtube", videoId: "dQw4w9WgXcQ" },
      { kind: "feed", url: "https://cdn.example/4.mp3" },
    ]);
  });

  it("explains a private video", async () => {
    on("youtube.com/oembed", 401);
    await expect(findEpisode("https://youtu.be/dQw4w9WgXcQ")).rejects.toThrow(/private/);
  });

  it("lets the browser ask Apple when Apple refuses the server", async () => {
    on("itunes.apple.com", 403);
    on(FEED, feed);
    const answers: Record<string, object[] | null> = {};
    let result = await withAppleRelay(answers, () => findEpisode("Strength Lab 123"));
    for (let round = 0; "askApple" in result && round < 5; round++) {
      for (const url of result.askApple) answers[url] = url.includes("entity=podcast&") ? [show] : [];
      result = await withAppleRelay(answers, () => findEpisode("Strength Lab 123"));
    }
    expect(result).toMatchObject({ certain: true, episodes: [{ title: "Building Muscle" }] });
  });

  it("says so when Apple refuses the browser as well", async () => {
    on("itunes.apple.com", 403);
    const answers: Record<string, null> = {};
    const ask = async () => {
      for (let round = 0; round < 5; round++) {
        const result = await withAppleRelay(answers, () => findEpisode("Strength Lab 123"));
        if (!("askApple" in result)) return result;
        for (const url of result.askApple) answers[url] = null;
      }
    };
    await expect(ask()).rejects.toThrow(/isn’t answering/);
  });

  it("never follows a link to a private address", async () => {
    await expect(findEpisode("http://169.254.169.254/latest/meta")).rejects.toThrow(/Couldn’t read/);
  });
});

describe("finding a YouTube video by name", () => {
  const video = (id: string, title: string, channelTitle: string) => ({
    id: id.padEnd(11, "x"),
    snippet: { title, channelTitle, publishedAt: "2026-01-05T08:00:00Z" },
    contentDetails: { duration: "PT20M" },
  });
  const youtube = (...items: ReturnType<typeof video>[]) => {
    vi.stubEnv("YOUTUBE_API_KEY", "test");
    on("youtube/v3/search", { items: items.map(({ id }) => ({ id: { videoId: id } })) });
    on("youtube/v3/videos", { items });
  };

  it("goes ahead when one video has every word asked for", async () => {
    youtube(video("a", "Running news", "Other"), video("b", "Heat Training Explained", "David Roach"));
    const found = await findVideo("David Roach heat training YouTube video");
    expect(found).toMatchObject({ certain: true, episodes: [{ title: "Heat Training Explained", seconds: 1200 }] });
  });

  it("asks when several fit", async () => {
    youtube(video("a", "Heat Training", "David Roach"), video("b", "Heat Training Q&A", "David Roach"));
    const found = await findVideo("David Roach heat training");
    expect(found.certain).toBe(false);
    expect(found.episodes.map(({ title }) => title)).toEqual(["Heat Training", "Heat Training Q&A"]);
  });

  it("says what to do without a key, or when YouTube refuses", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    on("itunes.apple.com", { results: [] });
    expect((await findVideo("David Roach heat training")).message).toMatch(/YOUTUBE_API_KEY/);
    vi.stubEnv("YOUTUBE_API_KEY", "test");
    on("youtube/v3/search", 403);
    await expect(findVideo("David Roach heat training")).rejects.toThrow(/refused.*Paste the video/);
  });

  it.each([
    ["API_KEY_INVALID", /isn’t valid/],
    ["SERVICE_DISABLED", /not enabled/],
    ["API_KEY_SERVICE_BLOCKED", /restrictions/],
    ["quotaExceeded", /used up/],
  ])("explains %s", async (reason, message) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("YOUTUBE_API_KEY", "test");
    vi.stubGlobal("fetch", async () => Response.json({ error: { details: [{ reason }] } }, { status: 403 }));
    await expect(findVideo("David Roach heat training")).rejects.toThrow(message);
  });
});
