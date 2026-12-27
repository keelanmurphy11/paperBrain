import { fetchJson, safeFetch } from "@/lib/podcast/safe-fetch";
import { isoDate, plainText } from "@/lib/podcast/feed";
import { similarity } from "@/lib/podcast/match";
import { PodcastError, type Episode } from "@/lib/podcast/types";

const API = "https://www.googleapis.com/youtube/v3";

type Video = {
  id: string;
  snippet?: {
    title?: string;
    channelTitle?: string;
    publishedAt?: string;
    description?: string;
  };
  contentDetails?: { duration?: string };
};

function apiKey(): string | null {
  return process.env.YOUTUBE_API_KEY?.trim() || null;
}

export function canSearchYoutube(): boolean {
  return apiKey() !== null;
}

/** Details of one public video. Throws when it is private or doesn't exist. */
export async function readVideo(videoId: string): Promise<Episode> {
  if (canSearchYoutube()) {
    const [video] = await readVideos([videoId]).catch(() => []);
    if (video) return video;
  }
  const url = videoUrl(videoId);
  const response = await safeFetch(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`
  );
  if ([400, 401, 403, 404].includes(response.status)) {
    throw new PodcastError(
      "That YouTube video is private or no longer there. Try another link, or upload the audio file."
    );
  }
  if (!response.ok) throw new Error(`YouTube answered ${response.status}`);
  const data = (await response.json()) as { title?: string; author_name?: string };
  return toEpisode({
    id: videoId,
    snippet: { title: data.title, channelTitle: data.author_name },
  });
}

/** Search costs 100 of the 10,000 free units a day, so about 100 searches. */
export async function searchYoutube(query: string): Promise<Episode[]> {
  const key = apiKey();
  if (!key) return [];
  const { items = [] } = await fetchJson<{ items?: { id?: { videoId?: string } }[] }>(
    `${API}/search?${new URLSearchParams({ part: "id", type: "video", maxResults: "10", q: query.slice(0, 200), key })}`
  );
  return readVideos(items.flatMap((item) => item.id?.videoId ?? []));
}

/** The same episode on YouTube. A clip or another show's upload doesn't count. */
export async function findOnYoutube(episode: Episode): Promise<Episode | null> {
  const videos = await searchYoutube([episode.show, episode.title].filter(Boolean).join(" "));
  return videos.find((video) => isSameEpisode(episode, video)) ?? null;
}

export function isSameEpisode(episode: Episode, video: Episode): boolean {
  if (!episode.seconds || !video.seconds) return false;
  // Feeds carry adverts that the video doesn't, so the lengths differ a little.
  const lengthsAgree =
    Math.abs(episode.seconds - video.seconds) <= Math.max(300, episode.seconds * 0.1);
  const { show } = episode;
  const names = [episode.title, `${episode.title} ${show ?? ""}`];
  const title = Math.max(...names.map((name) => similarity(name, video.title)));
  const sameChannel = show !== null && similarity(show, video.show ?? "") >= 0.5;
  return lengthsAgree && title >= (sameChannel ? 0.5 : 0.85);
}

async function readVideos(ids: string[]): Promise<Episode[]> {
  const key = apiKey();
  if (!key || !ids.length) return [];
  const { items = [] } = await fetchJson<{ items?: Video[] }>(
    `${API}/videos?${new URLSearchParams({ part: "snippet,contentDetails", id: ids.join(","), key })}`
  );
  return items.map(toEpisode);
}

function toEpisode(video: Video): Episode {
  return {
    title: (video.snippet?.title || "YouTube video").slice(0, 500),
    show: video.snippet?.channelTitle?.slice(0, 300) ?? null,
    url: videoUrl(video.id),
    publishedOn: isoDate(video.snippet?.publishedAt),
    seconds: readIsoDuration(video.contentDetails?.duration ?? ""),
    description: plainText(video.snippet?.description),
    routes: [{ kind: "youtube", videoId: video.id }],
  };
}

export function videoUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

/** "PT1H2M3S" in seconds. */
export function readIsoDuration(value: string): number | null {
  const match = value.match(/^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return null;
  const [days, hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0));
  return days * 86400 + hours * 3600 + minutes * 60 + seconds || null;
}
