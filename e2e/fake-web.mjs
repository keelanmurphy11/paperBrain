/**
 * Loaded into the app's server during browser tests. Plays Gemini, Apple's
 * podcast directory, Spotify and one show's audio server, so no test needs a
 * key or leaves this machine. Requests to 127.0.0.1 go through as usual.
 */
const realFetch = globalThis.fetch;
const GEMINI = "https://generativelanguage.googleapis.com";

const json = (body, status = 200) => Response.json(body, { status });
const files = new Set();
const interactions = new Map();

const episodes = [
  { id: 1, title: "Build Muscle with Ann Lee", show: "Strength Lab", minutes: 30 },
  { id: 2, title: "Sleep Basics", show: "Strength Lab", minutes: 90 },
  { id: 3, title: "Sleep Myths", show: "Strength Lab", minutes: 40 },
].map(({ id, title, show, minutes }) => ({
  wrapperType: "podcastEpisode",
  trackId: id,
  collectionId: 9,
  trackName: title,
  collectionName: show,
  trackViewUrl: `https://podcasts.apple.com/us/podcast/x/id9?i=${id}`,
  episodeUrl: `https://cdn.example.com/${id}.mp3`,
  trackTimeMillis: minutes * 60_000,
  releaseDate: "2026-01-05T08:00:00Z",
}));

const videos = ["Heat Training", "Heat Training Q&A"].map((title, index) => ({
  id: `heatvideo0${index}`,
  snippet: { title, channelTitle: "David Roach", publishedAt: "2026-01-05T08:00:00Z" },
  contentDetails: { duration: "PT20M" },
}));

function notesFor(request) {
  const media = request.input.find((part) => part.type !== "text");
  const prompt = request.input.find((part) => part.type === "text").text;
  const from = media?.processing?.start_offset ?? "whole";
  return {
    heard: !prompt.includes("Silent"),
    focus_match: "good",
    summary: "Ten hard sets a week is enough for most people.",
    topics: [
      {
        title: media ? "Weekly sets" : "Combined",
        bullets: [{ text: `Aim for ten hard sets per muscle (${from}).`, time: "0:12:34" }],
      },
    ],
    people: ["Ann Lee"],
    tags: ["strength"],
  };
}

/** Shortens every line to its first six words. The backup model and no storing are required. */
function simplify(request) {
  if (request.model !== "gemini-3.5-flash-lite" || request.store !== false) {
    return json({ error: { message: "Simplify must not use the podcast allowance or be stored" } }, 400);
  }
  const { text } = request.input[0];
  if (text.includes("used up")) return json({ error: { message: "Quota per day" } }, 429);
  const { sections } = JSON.parse(text.slice(text.indexOf("{")));
  const shorter = {
    sections: sections.map(({ id, lines }) => ({
      id,
      lines: lines.map(({ n, kind, text: line }) => ({
        kind,
        text: line.split(" ").slice(0, 6).join(" "),
        from: [n],
      })),
    })),
  };
  return json({
    id: "s",
    status: "completed",
    steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(shorter) }] }],
  });
}

async function answer(url, init) {
  if (url.hostname === "itunes.apple.com") {
    const term = (url.searchParams.get("term") ?? "").toLowerCase();
    // Apple often refuses servers. The browser is then asked to try.
    if (term.includes("refused")) return new Response(null, { status: 403 });
    const found =
      url.searchParams.get("entity") === "podcastEpisode"
        ? episodes.filter(({ trackName }) => term.split(" ").some((word) => trackName.toLowerCase().includes(word)))
        : [];
    return json({ results: found });
  }
  if (url.href.startsWith("https://open.spotify.com/oembed")) {
    return json({ title: "Build Muscle with Ann Lee" });
  }
  if (url.hostname === "open.spotify.com") {
    return new Response('<meta property="og:description" content="Strength Lab · Episode">');
  }
  if (url.hostname === "cdn.example.com") {
    return new Response(new Uint8Array(9 * 1024 * 1024), { headers: { "content-type": "audio/mpeg" } });
  }
  if (url.href.startsWith("https://www.googleapis.com/youtube/v3/search")) {
    return json({ items: videos.map(({ id }) => ({ id: { videoId: id } })) });
  }
  if (url.href.startsWith("https://www.googleapis.com/youtube/v3/videos")) return json({ items: videos });
  if (url.hostname === "journal.example.com") {
    const words = "Ten hard sets a week built more muscle than five. ".repeat(60);
    return new Response(
      `<head><meta property="og:title" content="Sets and growth"></head><article><p>${words}</p></article>`,
      { headers: { "content-type": "text/html" } }
    );
  }
  if (url.origin !== GEMINI) return json({ error: "Not covered by the tests" }, 404);

  if (url.pathname === "/upload/v1beta/files") {
    if (!url.searchParams.has("upload_id")) {
      const { file } = JSON.parse(init.body);
      return new Response("{}", {
        headers: { "x-goog-upload-url": `${GEMINI}/upload/v1beta/files?upload_id=${file.name}` },
      });
    }
    if (new Headers(init.headers).get("x-goog-upload-command").includes("finalize")) {
      files.add(url.searchParams.get("upload_id"));
    }
    return json({});
  }
  const file = url.pathname.match(/\/(files\/[\w-]+)$/)?.[1];
  if (file) {
    // The browser's own upload is answered in the test, so it isn't in `files`.
    return json({ name: file, uri: `${GEMINI}/v1beta/${file}`, mimeType: "audio/mpeg", state: "ACTIVE" });
  }
  if (url.pathname.endsWith(":countTokens")) return json({ error: { message: "No" } }, 400);
  if (url.pathname.endsWith("/interactions") && init?.method === "POST") {
    const request = JSON.parse(init.body);
    if (!request.background) return simplify(request);
    const id = `i${interactions.size + 1}`;
    interactions.set(id, { polls: 0, notes: notesFor(request) });
    return json({ id, status: "in_progress" });
  }
  const interaction = interactions.get(url.pathname.split("/").pop());
  if (interaction) {
    interaction.polls += 1;
    if (interaction.polls === 1) return json({ id: "i", status: "in_progress" });
    return json({
      id: "i",
      status: "completed",
      steps: [
        { type: "model_output", content: [{ type: "text", text: JSON.stringify(interaction.notes) }] },
      ],
    });
  }
  return json({ error: { code: 404, message: "Not found" } }, 404);
}

globalThis.fetch = async (input, init) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request ? request.url : input);
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return realFetch(input, init);
  const body = request?.body ? await request.clone().text() : init?.body;
  return answer(url, { method: request?.method, headers: request?.headers, ...init, body });
};
