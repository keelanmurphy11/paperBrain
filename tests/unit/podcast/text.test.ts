import { coverParts } from "@/lib/podcast/notes";
import { describe, expect, it } from "vitest";
import { parseFeed, readDuration } from "@/lib/podcast/feed";
import { findUrl, readLink } from "@/lib/podcast/links";
import { coverage, readRequest, showScore, similarity, titleHasNumber } from "@/lib/podcast/match";
import { showFromSpotifyPage } from "@/lib/podcast/find";
import { audioType } from "@/lib/podcast/transfer";
import { isSameEpisode, readIsoDuration } from "@/lib/podcast/youtube";
import type { Episode } from "@/lib/podcast/types";

describe("reading links", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30s", "dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ?si=abc", "dQw4w9WgXcQ"],
    ["https://m.youtube.com/live/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://music.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
  ])("knows the video in %s", (url, videoId) => {
    expect(readLink(url)).toEqual({ site: "youtube", videoId });
  });

  it("reads Spotify, Apple and audio links", () => {
    expect(readLink("https://open.spotify.com/intl-de/episode/4rOoJ6Egrf8K2IrywzwOMk?si=1")).toEqual({
      site: "spotify",
      episodeId: "4rOoJ6Egrf8K2IrywzwOMk",
    });
    expect(
      readLink("https://podcasts.apple.com/ie/podcast/how-to-build-muscle/id1545953110?i=1000600000001")
    ).toEqual({
      site: "apple",
      country: "ie",
      showId: "1545953110",
      episodeId: "1000600000001",
      slug: "how to build muscle",
    });
    expect(readLink("https://cdn.example.com/a/ep1.mp3?x=1")?.site).toBe("audio");
    expect(readLink("https://spotify.link/abc")?.site).toBe("other");
    expect(readLink("https://open.spotify.com/show/abc")?.site).toBe("other");
  });

  it("finds the link inside shared text", () => {
    expect(findUrl("Listen to this: https://youtu.be/dQw4w9WgXcQ.")).toBe("https://youtu.be/dQw4w9WgXcQ");
    expect(findUrl("youtu.be/dQw4w9WgXcQ")).toBe("https://youtu.be/dQw4w9WgXcQ");
    expect(findUrl("Huberman Lab 123")).toBeNull();
  });
});

describe("reading a typed request", () => {
  it.each([
    ["Huberman Lab 123", "Huberman Lab", 123],
    ["huberman lab episode 123", "huberman lab", 123],
    ["The Drive #45", "The Drive", 45],
    ["Ep. 7 of Acquired", "of Acquired", 7],
  ])("splits %s", (input, text, number) => {
    expect(readRequest(input)).toEqual({ text, number, latest: false });
  });

  it("understands latest, and leaves names alone", () => {
    expect(readRequest("latest episode of The Drive")).toEqual({
      text: "The Drive",
      number: null,
      latest: true,
    });
    expect(readRequest("Layne Norton on protein").number).toBeNull();
  });

  it("matches numbers in titles without mixing up 12 and 123", () => {
    expect(titleHasNumber("#12: Sleep", 12)).toBe(true);
    expect(titleHasNumber("123 - Sleep", 123)).toBe(true);
    expect(titleHasNumber("Sleep | Ep. 012", 12)).toBe(true);
    expect(titleHasNumber("#123: Sleep", 12)).toBe(false);
    expect(titleHasNumber("5 ways to sleep in 12 days", 12)).toBe(false);
  });

  it("recognises a show by the start of its full name", () => {
    const full = showScore("diary of a ceo", "The Diary Of A CEO with Steven Bartlett");
    expect(full).toBeGreaterThan(showScore("diary of a ceo", "The Diary of a Praying CEO Podcast") + 0.1);
  });

  it("compares names whatever their case, accents and punctuation", () => {
    expect(similarity("Dr. Andy Galpin: Build Strength", "dr andy galpin – build strength")).toBe(1);
    expect(coverage("beyoncé", "Beyonce interview")).toBe(1);
    expect(similarity("Sleep", "Protein")).toBe(0);
  });
});

describe("reading feeds and pages", () => {
  it("reads episodes, and skips ones with no audio", () => {
    const [episode, ...rest] = parseFeed(
      `<rss><channel><title>The &amp; Show</title><link>https://show.example</link>
        <item><title><![CDATA[#7: Grip & strength]]></title><guid isPermaLink="false">g7</guid>
          <pubDate>Mon, 05 Jan 2026 08:00:00 GMT</pubDate><itunes:episode>7</itunes:episode>
          <itunes:duration>1:02:03</itunes:duration><description>&lt;p&gt;With Ann Lee&lt;/p&gt;</description>
          <enclosure url="https://cdn.example/7.mp3?a=1&amp;b=2" type="audio/mpeg"/></item>
        <item><title>Text only</title></item></channel></rss>`,
      "https://show.example/feed"
    );
    expect(rest).toEqual([]);
    expect(episode).toMatchObject({
      title: "#7: Grip & strength",
      show: "The & Show",
      url: "https://show.example",
      publishedOn: "2026-01-05",
      seconds: 3723,
      description: "With Ann Lee",
      number: 7,
      routes: [{ kind: "feed", url: "https://cdn.example/7.mp3?a=1&b=2" }],
    });
  });

  it("reads lengths", () => {
    expect([readDuration("3723"), readDuration("62:03"), readDuration("soon")]).toEqual([3723, 3723, null]);
    expect([readIsoDuration("PT1H2M3S"), readIsoDuration("PT45S"), readIsoDuration("P0D")]).toEqual([3723, 45, null]);
  });

  it("reads the show from either form of Spotify's page", () => {
    const page = (text: string) => `<meta property="og:description" content="${text}"/>`;
    expect(showFromSpotifyPage(page("Huberman Lab · Episode"))).toBe("Huberman Lab");
    expect(showFromSpotifyPage(page("Listen to this episode from The Drive on Spotify. Hi"))).toBe("The Drive");
    expect(showFromSpotifyPage("<p>nothing</p>")).toBeNull();
  });

  it("names the audio type the way Gemini expects", () => {
    expect(audioType("audio/x-m4a", "a")).toBe("audio/m4a");
    expect(audioType("application/octet-stream", "/x/a.MP3")).toBe("audio/mpeg");
    expect(audioType("text/html", "/page")).toBeNull();
  });
});

it("tells the full episode on YouTube from a clip and from another show", () => {
  const episode = {
    title: "How to Build Muscle",
    show: "Strength Lab",
    seconds: 7200,
  } as Episode;
  const video = (changes: Partial<Episode>) => ({ ...episode, ...changes }) as Episode;
  expect(isSameEpisode(episode, video({ title: "How to Build Muscle | Strength Lab", seconds: 7000 }))).toBe(true);
  expect(isSameEpisode(episode, video({ seconds: 600 }))).toBe(false);
  expect(isSameEpisode(episode, video({ title: "How to Sleep", show: "Other" }))).toBe(false);
});

describe("combining a long episode", () => {
  const part = (time: string, text: string, heard = true) => ({
    heard,
    focus_match: "good" as const,
    summary: "Sum.",
    topics: heard ? [{ title: text, bullets: [{ text, time }] }] : [],
    people: [],
    tags: [],
  });

  it("puts back a part the combining left out, and names a silent one", () => {
    const result = coverParts(part("0:10:00", "first"), [
      { clip: { start: 0, end: 2000 }, notes: part("0:10:00", "first") },
      { clip: { start: 2000, end: 4000 }, notes: part("0:50:00", "second") },
      { clip: { start: 4000, end: null }, notes: part("", "", false) },
    ]);
    expect(result.topics.map((topic) => topic.title)).toEqual(["first", "second"]);
    expect(result.summary).toBe("Sum. No notes could be taken from 1:06:40 to the end.");
  });
});
