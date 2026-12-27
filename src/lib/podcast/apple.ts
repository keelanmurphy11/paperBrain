import { AsyncLocalStorage } from "node:async_hooks";
import { isoDate, plainText } from "@/lib/podcast/feed";
import { safeFetch } from "@/lib/podcast/safe-fetch";
import {
  PodcastError,
  type AppleAnswers,
  type AppleItem,
  type Episode,
  type NeedsApple,
} from "@/lib/podcast/types";

/** Apple's free podcast directory. No key needed. About 20 requests a minute. */
const API = "https://itunes.apple.com";

export type Show = { id: string; name: string; feedUrl: string };
export type AppleEpisode = Episode & {
  id: string;
  showId: string | null;
  feedUrl: string | null;
};

type Relay = { answers: AppleAnswers; needed: Set<string> };
const relay = new AsyncLocalStorage<Relay>();

/**
 * Apple limits requests by internet address, and servers share theirs with many
 * other apps, so Apple often refuses them. The person's own phone or laptop
 * isn't refused. When the server is, this returns the addresses for the browser
 * to ask, and is called again with the answers.
 */
export async function withAppleRelay<T>(
  answers: AppleAnswers,
  run: () => Promise<T>
): Promise<T | NeedsApple> {
  const state: Relay = { answers, needed: new Set() };
  const needsApple = () => ({ askApple: [...state.needed] });
  try {
    const result = await relay.run(state, run);
    return state.needed.size ? needsApple() : result;
  } catch (error) {
    if (state.needed.size) return needsApple();
    throw error;
  }
}

async function ask(path: string, params: Record<string, string>): Promise<AppleItem[]> {
  const url = `${API}/${path}?${new URLSearchParams(params)}`;
  const state = relay.getStore();
  const known = state?.answers[url];
  if (known) return known;
  // Once Apple has refused the server, don't lose time asking again.
  const serverRefused = state && Object.keys(state.answers).length > 0;
  if (!serverRefused) {
    const response = await safeFetch(url).catch(() => null);
    if (response?.ok) {
      const { results = [] } = (await response.json()) as { results?: AppleItem[] };
      return results;
    }
    if (known !== null) state?.needed.add(url);
  } else if (known !== null) {
    state.needed.add(url);
  }
  throw new PodcastError(
    "Apple’s podcast directory isn’t answering. Try again in a minute, or paste a YouTube link."
  );
}

export async function searchShows(term: string): Promise<Show[]> {
  if (!term) return [];
  return toShows(await ask("search", { media: "podcast", entity: "podcast", limit: "8", term }));
}

export async function searchEpisodes(term: string): Promise<AppleEpisode[]> {
  if (!term) return [];
  return toEpisodes(
    await ask("search", { media: "podcast", entity: "podcastEpisode", limit: "25", term })
  );
}

/** A show and its newest episodes (Apple returns 200 at most). */
export async function lookUpShow(
  showId: string,
  country = "us"
): Promise<{ show: Show | null; episodes: AppleEpisode[] }> {
  const items = await ask("lookup", {
    id: showId,
    country,
    media: "podcast",
    entity: "podcastEpisode",
    limit: "200",
  });
  return { show: toShows(items)[0] ?? null, episodes: toEpisodes(items) };
}

function toShows(items: AppleItem[]): Show[] {
  return items.flatMap((item) =>
    item.kind === "podcast" && item.feedUrl && item.collectionId
      ? [
          {
            id: String(item.collectionId),
            name: item.collectionName ?? item.trackName ?? "",
            feedUrl: item.feedUrl,
          },
        ]
      : []
  );
}

function toEpisodes(items: AppleItem[]): AppleEpisode[] {
  return items.flatMap((item) => {
    if (item.wrapperType !== "podcastEpisode" && item.kind !== "podcast-episode") return [];
    if (!item.trackId || !item.trackName || !item.trackViewUrl || !item.episodeUrl) return [];
    return [
      {
        id: String(item.trackId),
        showId: item.collectionId ? String(item.collectionId) : null,
        feedUrl: item.feedUrl ?? null,
        title: item.trackName.slice(0, 500),
        show: item.collectionName?.slice(0, 300) ?? null,
        url: item.trackViewUrl,
        publishedOn: isoDate(item.releaseDate),
        seconds: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : null,
        description: plainText(item.description),
        routes: [{ kind: "feed" as const, url: item.episodeUrl }],
      },
    ];
  });
}
