import { XMLParser } from "fast-xml-parser";
import { fetchText } from "@/lib/podcast/safe-fetch";
import type { Episode } from "@/lib/podcast/types";

export type FeedEpisode = Episode & { number: number | null; guid: string | null };

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  parseTagValue: false,
  parseAttributeValue: false,
  // Some shows have thousands of episodes with escaped characters in each.
  processEntities: { enabled: true, maxTotalExpansions: 5_000_000, maxExpandedLength: 50_000_000 },
  htmlEntities: true,
});

type Node = Record<string, unknown>;

/** Every playable episode in a podcast's public feed, newest first as published. */
export async function readFeed(feedUrl: string): Promise<FeedEpisode[]> {
  return parseFeed(await fetchText(feedUrl, 40_000_000), feedUrl);
}

export function parseFeed(xml: string, feedUrl: string): FeedEpisode[] {
  const channel = (parser.parse(xml) as { rss?: { channel?: Node } }).rss?.channel;
  if (!channel) throw new Error("Not a podcast feed");
  const show = text(channel.title) || null;
  const showLink = httpUrl(text(channel.link)) ?? feedUrl;
  const items = channel.item ? [channel.item].flat() : [];
  return (items as Node[]).flatMap((item) => {
    const enclosure = [item.enclosure].flat()[0] as Node | undefined;
    const audio = httpUrl(text(enclosure?.["@url"]));
    const title = text(item.title) || text(item["itunes:title"]);
    if (!audio || !title) return [];
    const number = Number(text(item["itunes:episode"]));
    return [
      {
        title: title.slice(0, 500),
        show: show?.slice(0, 300) ?? null,
        url: httpUrl(text(item.link)) ?? showLink,
        publishedOn: isoDate(text(item.pubDate)),
        seconds: readDuration(text(item["itunes:duration"])),
        description: plainText(
          text(item["content:encoded"]) || text(item.description) || text(item["itunes:summary"])
        ),
        routes: [{ kind: "feed" as const, url: audio }],
        number: Number.isInteger(number) && number > 0 ? number : null,
        guid: text(item.guid) || null,
      },
    ];
  });
}

function text(value: unknown): string {
  const first = Array.isArray(value) ? value[0] : value;
  if (first && typeof first === "object") return text((first as Node)["#text"]);
  return first === undefined || first === null ? "" : String(first).trim();
}

function httpUrl(value: string): string | null {
  return /^https?:\/\//i.test(value) && URL.canParse(value) ? value : null;
}

/** "3723", "62:03" or "1:02:03" in seconds. */
export function readDuration(value: string): number | null {
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(value)) return null;
  const seconds = value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  return seconds > 0 ? Math.round(seconds) : null;
}

export function isoDate(value: string | undefined): string | null {
  const date = new Date(value ?? "");
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

export function plainText(html: string | undefined, max = 1500): string | null {
  const clean = (html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean ? clean.slice(0, max) : null;
}
