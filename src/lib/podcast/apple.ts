import { isoDate, plainText } from "@/lib/podcast/feed";
import { fetchJson } from "@/lib/podcast/safe-fetch";
import type { Episode } from "@/lib/podcast/types";

/** Apple's free podcast directory. No key needed. About 20 requests a minute. */
const API = "https://itunes.apple.com";

type Item = {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  trackName?: string;
  collectionId?: number;
  collectionName?: string;
  feedUrl?: string;
  trackViewUrl?: string;
  episodeUrl?: string;
  episodeGuid?: string;
  trackTimeMillis?: number;
  releaseDate?: string;
  description?: string;
};

export type Show = { name: string; feedUrl: string };
export type AppleEpisode = Episode & {
  id: string;
  guid: string | null;
  feedUrl: string | null;
};

async function ask(path: string, params: Record<string, string>): Promise<Item[]> {
  const data = await fetchJson<{ results?: Item[] }>(
    `${API}/${path}?${new URLSearchParams(params)}`
  );
  return data.results ?? [];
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
  country: string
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

function toShows(items: Item[]): Show[] {
  return items.flatMap((item) =>
    item.kind === "podcast" && item.feedUrl
      ? [{ name: item.collectionName ?? item.trackName ?? "", feedUrl: item.feedUrl }]
      : []
  );
}

function toEpisodes(items: Item[]): AppleEpisode[] {
  return items.flatMap((item) => {
    if (item.wrapperType !== "podcastEpisode" && item.kind !== "podcast-episode") return [];
    if (!item.trackId || !item.trackName || !item.trackViewUrl || !item.episodeUrl) return [];
    return [
      {
        id: String(item.trackId),
        guid: item.episodeGuid ?? null,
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
