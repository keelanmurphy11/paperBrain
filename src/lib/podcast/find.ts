import {
  lookUpShow,
  searchEpisodes,
  searchShows,
  type AppleEpisode,
  type Show,
} from "@/lib/podcast/apple";
import { readFeed } from "@/lib/podcast/feed";
import { findUrl, readLink, type Link } from "@/lib/podcast/links";
import { coverage, readRequest, showScore, similarity, titleHasNumber } from "@/lib/podcast/match";
import { fetchText, safeFetch } from "@/lib/podcast/safe-fetch";
import { episodeSchema, PodcastError, type Episode, type FindResult } from "@/lib/podcast/types";
import { canSearchYoutube, readVideo, searchYoutube } from "@/lib/podcast/youtube";
import { decodeBasicHtmlEntities } from "@/lib/url";

const MAX_CHOICES = 6;
/** Titles this alike are the same episode. Sites add show names and numbers. */
const SAME_TITLE = 0.8;

type Scored = { episode: Episode; score: number };

/** Work out which episode a link, name or number means. */
export async function findEpisode(input: string): Promise<FindResult> {
  const url = findUrl(input);
  let link = url ? readLink(url) : null;
  if (link?.site === "other") link = await followLink(link.url);
  const result = link ? await fromLink(link) : await fromWords(input);
  return {
    ...result,
    episodes: result.episodes.map((episode) => episodeSchema.parse(episode)),
  };
}

/** Work out which YouTube video a link, or a name and channel, means. */
export async function findVideo(input: string): Promise<FindResult> {
  if (findUrl(input)) return findEpisode(input);
  if (!canSearchYoutube()) {
    // Many talks on YouTube are podcasts too, and those can be found without a key.
    const found = await findEpisode(input);
    return found.episodes.length ? { ...found, certain: false } : { ...found, message: NO_YOUTUBE_KEY };
  }
  const videos = await searchYoutube(input).catch((error) => {
    console.error("Searching YouTube failed", error);
    throw new PodcastError(
      "YouTube wouldn’t search just now. The day’s 100 free searches may be used up. Paste the link instead."
    );
  });
  const asked = input.replace(/\b(?:youtube|video|channel)\b/gi, " ").trim() || input;
  // YouTube's own order decides between equally good names.
  const ranked = rank(videos, (video) => coverage(asked, `${video.show ?? ""} ${video.title}`));
  const found = decide(ranked, 0.99);
  return {
    ...found,
    message: found.episodes.length
      ? undefined
      : "YouTube found nothing by that name. Check the spelling, or paste the link.",
  };
}

const NO_YOUTUBE_KEY =
  "YouTube can’t be searched by name until YOUTUBE_API_KEY is added in Vercel. Paste the link for now.";

async function fromLink(link: Link): Promise<FindResult> {
  switch (link.site) {
    case "youtube":
      return fromYoutube(link.videoId);
    case "apple":
      return fromApple(link);
    case "spotify":
      return fromSpotify(link.episodeId);
    case "audio": {
      const name = decodeURIComponent(new URL(link.url).pathname.split("/").pop() ?? "Audio");
      return certain({
        title: name.replace(/\.\w+$/, "") || "Audio",
        show: null,
        url: link.url,
        publishedOn: null,
        seconds: null,
        description: null,
        routes: [{ kind: "feed", url: link.url }],
      });
    }
    case "other":
      return fromPage(link.url);
  }
}

/** Share links such as spotify.link lead to a link that can be read. */
async function followLink(url: string): Promise<Link> {
  try {
    const response = await safeFetch(url);
    await response.body?.cancel();
    return readLink(response.url || url) ?? { site: "other", url };
  } catch {
    return { site: "other", url };
  }
}

async function fromYoutube(videoId: string): Promise<FindResult> {
  const video = await readVideo(videoId);
  // The show's own feed is a second way in if YouTube doesn't work, and it
  // tells how long the episode is when there is no YouTube key.
  const twin = await findTwin(video.title, video.show).catch(() => null);
  if (twin && (!video.seconds || closeInLength(twin, video))) {
    video.routes.push(...twin.routes);
    video.publishedOn ??= twin.publishedOn;
    video.description ??= twin.description;
  }
  return certain(video);
}

async function fromApple(link: Extract<Link, { site: "apple" }>): Promise<FindResult> {
  const { show, episodes } = await lookUpShow(link.showId, link.country);
  if (!link.episodeId) {
    const latest = episodes.length || !show ? episodes : await readShow(show);
    return choices(
      latest.slice(0, MAX_CHOICES),
      "That link is for the whole show. Pick an episode, or type the show with an episode name or number."
    );
  }
  const exact = episodes.find((episode) => episode.id === link.episodeId);
  if (exact) return certain(exact);
  // Older than the newest 200: the show's feed has it, matched by name.
  const older = show ? await readShow(show) : [];
  const best = rank(older, (episode) => similarity(link.slug, episode.title));
  return decide(best, SAME_TITLE);
}

async function fromSpotify(episodeId: string): Promise<FindResult> {
  const url = `https://open.spotify.com/episode/${episodeId}`;
  const [title, show] = await Promise.all([spotifyTitle(url), spotifyShow(url)]);
  if (!title) {
    throw new PodcastError(
      "Spotify didn’t say which episode that is. Type the show and episode name instead."
    );
  }
  const twin = await findTwin(title, show);
  if (twin) return certain({ ...twin, url });

  const found = await fromWords([show, title].filter(Boolean).join(" "));
  const alike = found.episodes.filter((episode) => similarity(title, episode.title) >= 0.5);
  if (alike.length) return choices(alike.map((episode) => ({ ...episode, url })));
  return {
    certain: false,
    episodes: [],
    message: `Couldn’t find “${title}” outside Spotify, and Spotify locks its audio. If it’s on YouTube, paste that link. Otherwise upload the audio file.`,
  };
}

async function spotifyTitle(url: string): Promise<string | null> {
  const response = await safeFetch(
    `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`
  );
  if (!response.ok) return null;
  const { title } = (await response.json()) as { title?: string };
  return title?.trim() || null;
}

/** Spotify's link preview gives only the episode. The page also names the show. */
async function spotifyShow(url: string): Promise<string | null> {
  try {
    return showFromSpotifyPage(await fetchText(url));
  } catch {
    return null;
  }
}

export function showFromSpotifyPage(html: string): string | null {
  const description = metaContent(html, "og:description") ?? "";
  const name =
    description.match(/^(.+?)\s+·\s+(?:Episode|Podcast)/i)?.[1] ??
    description.match(/episode (?:from|of) (.+?) on Spotify/i)?.[1];
  return name?.trim() || null;
}

async function fromPage(url: string): Promise<FindResult> {
  const html = await fetchText(url).catch(() => "");
  const title = metaContent(html, "og:title") ?? html.match(/<title[^>]*>([^<]+)/i)?.[1];
  if (!title) {
    throw new PodcastError(
      "Couldn’t read that link. Paste a Spotify, Apple Podcasts or YouTube link, or type the show and episode name."
    );
  }
  const found = await fromWords(decodeBasicHtmlEntities(title).trim());
  return { ...found, certain: false };
}

function metaContent(html: string, property: string): string | null {
  const tag = (html.match(/<meta\b[^>]*>/gi) ?? []).find((meta) =>
    new RegExp(`(?:property|name)=["']${property}["']`, "i").test(meta)
  );
  const content = tag?.match(/content="([^"]*)"/i)?.[1] ?? tag?.match(/content='([^']*)'/i)?.[1];
  return content ? decodeBasicHtmlEntities(content).trim() || null : null;
}

/** The one episode with this title, or null if none or several fit. */
async function findTwin(title: string, show: string | null): Promise<Episode | null> {
  const fits = (episode: Episode) => {
    if (show && coverage(show, episode.show ?? "") < 0.5 && coverage(episode.show ?? "", show) < 0.5) {
      return 0;
    }
    return titleScore(title, episode);
  };
  const found = await searchEpisodes([show, title].filter(Boolean).join(" "));
  if (!found.length || rank(found, fits)[0]?.score < SAME_TITLE) {
    found.push(...(await searchEpisodes(title)));
  }
  let best = rank(found, fits);
  if (show && !(best[0]?.score >= SAME_TITLE)) {
    const shows = (await searchShows(show)).filter((item) => similarity(show, item.name) >= 0.6);
    best = rank(await readShows(shows.slice(0, 2)), fits);
  }
  const [first, second] = best;
  if (!first || first.score < SAME_TITLE) return null;
  // Without the show's name, two shows can have an episode called the same.
  if (second && second.score >= first.score && second.episode.show !== first.episode.show) {
    return null;
  }
  return first.episode;
}

function titleScore(title: string, episode: Episode): number {
  return Math.max(
    similarity(title, episode.title),
    similarity(title, `${episode.show ?? ""} ${episode.title}`)
  );
}

async function fromWords(input: string): Promise<FindResult> {
  const asked = readRequest(input);
  if (!asked.text) {
    throw new PodcastError("A number on its own isn’t enough. Add the name of the show.");
  }
  const [shows, episodes] = await Promise.all([
    searchShows(asked.text),
    searchEpisodes(input.trim()),
  ]);

  const nearest = nearestShows(asked.text, shows, episodes);
  if (asked.number !== null || asked.latest) {
    const lists = await Promise.all(
      nearest.slice(0, 3).map(async ({ show, score }) => {
        const all = await readShow(show);
        const hits = asked.latest ? newest(all) : withNumber(all, asked.number!);
        return hits.map((episode) => ({ episode, score }));
      })
    );
    const hits = lists.flat().sort((a, b) => b.score - a.score);
    if (hits.length) return decide(hits, 0.9);
  }

  // The show's name is often in the request, so look through all its episodes too.
  const named = (name: string | null) => coverage(name ?? "", input) >= 0.99;
  const mentioned = nearest.filter(({ show }) => named(show.name)).slice(0, 2);
  const all: Episode[] = [...episodes, ...(await readShows(mentioned.map(({ show }) => show)))];
  const best = rank(all, (episode) => {
    const heading = `${episode.show ?? ""} ${episode.title}`;
    return (
      coverage(input, heading) +
      // Words in the description count a little: guests are often named only there.
      0.2 * coverage(input, `${heading} ${episode.description ?? ""}`) +
      // "acquired costco" means the show Acquired, not Acquired Tastings.
      (named(episode.show) ? 0.2 : 0)
    );
  }).filter(({ score }) => score >= 0.6);
  if (best.length) {
    const found = decide(best, 1.19);
    if (asked.number === null) return found;
    // The number itself wasn't found, so nothing here can be taken as certain.
    return choices(
      episodesOf(best),
      `Couldn’t find number ${asked.number}. These are the closest. A link will find it for certain.`
    );
  }

  const videos = await searchYoutube(input).catch(() => []);
  if (videos.length) return choices(videos.slice(0, MAX_CHOICES));
  return {
    certain: false,
    episodes: [],
    message: canSearchYoutube()
      ? "Nothing matched. Check the spelling, paste a link, or upload the audio file."
      : "Nothing matched in Apple’s podcast directory. Check the spelling, or paste a YouTube link.",
  };
}

function nearestShows(text: string, shows: Show[], episodes: AppleEpisode[]) {
  const all = new Map<string, Show>();
  for (const show of shows) all.set(show.feedUrl, show);
  for (const { feedUrl, show, showId } of episodes) {
    if (feedUrl && show && showId && !all.has(feedUrl)) {
      all.set(feedUrl, { id: showId, name: show, feedUrl });
    }
  }
  return [...all.values()]
    .map((show) => ({ show, score: showScore(text, show.name) }))
    .filter(({ score }) => score >= 0.3)
    .sort((a, b) => b.score - a.score);
}

function newest(feed: Episode[]): Episode[] {
  return [...feed]
    .sort((a, b) => (b.publishedOn ?? "").localeCompare(a.publishedOn ?? ""))
    .slice(0, 1);
}

function withNumber(feed: Episode[], number: number): Episode[] {
  const inTitle = feed.filter((episode) => titleHasNumber(episode.title, number));
  return inTitle.length ? inTitle : feed.filter((episode) => (episode as { number?: number | null }).number === number);
}

async function readShows(shows: Show[]): Promise<Episode[]> {
  return (await Promise.all(shows.map(readShow))).flat();
}

/** All episodes from the show's feed, or the newest 200 from Apple if that fails. */
async function readShow(show: Show): Promise<Episode[]> {
  try {
    return await readFeed(show.feedUrl);
  } catch (error) {
    console.error(`Couldn’t read the feed of ${show.name}`, error);
    return (await lookUpShow(show.id).catch(() => null))?.episodes ?? [];
  }
}

/** Best first, with the same episode from two places listed once. */
function rank(episodes: Episode[], score: (episode: Episode) => number): Scored[] {
  const seen = new Set<string>();
  return episodes
    .map((episode) => ({ episode, score: score(episode) }))
    .sort((a, b) => b.score - a.score)
    .filter(({ episode }) => {
      const key = `${episode.show}|${episode.title}`.toLowerCase();
      return !seen.has(key) && seen.add(key);
    });
}

/** Go ahead only when the best one is good enough and clearly ahead. */
function decide(ranked: Scored[], enough: number): FindResult {
  const [first, second] = ranked;
  if (!first) return choices([]);
  if (first.score >= enough && (!second || first.score - second.score >= 0.1)) {
    return certain(first.episode);
  }
  return choices(episodesOf(ranked));
}

function episodesOf(ranked: Scored[]): Episode[] {
  return ranked.slice(0, MAX_CHOICES).map(({ episode }) => episode);
}

function closeInLength(a: Episode, b: Episode): boolean {
  if (!a.seconds || !b.seconds) return false;
  return Math.abs(a.seconds - b.seconds) <= Math.max(300, a.seconds * 0.1);
}

function certain(episode: Episode): FindResult {
  return { certain: true, episodes: [episode] };
}

function choices(episodes: Episode[], message?: string): FindResult {
  return {
    certain: false,
    episodes,
    message: episodes.length ? message : (message ?? "Nothing matched. Try the show and episode name."),
  };
}
