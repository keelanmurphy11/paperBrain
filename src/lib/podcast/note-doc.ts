import type { Notes } from "@/lib/podcast/notes";
import { parseTime } from "@/lib/podcast/time";
import type { Episode } from "@/lib/podcast/types";
import { videoUrl } from "@/lib/podcast/youtube";
import type { Json, TipTapDoc } from "@/types";

export type NoteDraft = {
  title: string;
  content: TipTapDoc;
  contentText: string;
  source: {
    id: string;
    url: string;
    title: string;
    show_name: string | null;
    episode_title: string;
    guests: string[];
    published_on: string | null;
  };
  tags: string[];
};

/** Lay the notes out as a Paperbrain note: the episode first, then the bullets. */
export function buildNote(options: {
  episode: Episode;
  focus: string;
  notes: Notes;
  /** Set when the times match this YouTube video, so they can link into it. */
  videoId: string | null;
  sourceId: string;
}): NoteDraft {
  const { episode, focus, notes, videoId, sourceId } = options;
  const sourceTitle = episode.show ? `${episode.show}: ${episode.title}` : episode.title;
  const content: Json[] = [
    { type: "sourceBlock", attrs: { sourceId, url: episode.url, title: sourceTitle } },
  ];
  const lines: string[] = [];

  const caveat = focusCaveat(focus, notes.focus_match);
  if (caveat) {
    content.push(paragraph([{ type: "text", text: caveat, marks: [{ type: "italic" }] }]));
    lines.push(caveat);
  }
  if (notes.summary) {
    content.push(paragraph([{ type: "text", text: notes.summary }]));
    lines.push(notes.summary);
  }
  for (const topic of notes.topics) {
    content.push({
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: topic.title }],
    });
    lines.push(topic.title);
    content.push({
      type: "bulletList",
      content: topic.bullets.map((bullet) => {
        lines.push(bullet.time ? `${bullet.text} ${bullet.time}` : bullet.text);
        return {
          type: "listItem",
          content: [paragraph([{ type: "text", text: bullet.text }, ...timeText(bullet.time, videoId)])],
        };
      }),
    });
  }

  return {
    title: episode.title,
    content: { type: "doc", content },
    contentText: lines.join("\n"),
    source: {
      id: sourceId,
      url: episode.url,
      title: sourceTitle,
      show_name: episode.show,
      episode_title: episode.title,
      guests: notes.people,
      published_on: episode.publishedOn,
    },
    tags: notes.tags,
  };
}

function focusCaveat(focus: string, match: Notes["focus_match"]): string | null {
  if (!focus || match === "good") return null;
  const amount = match === "none" ? "doesn’t cover" : "says little about";
  return `This episode ${amount} what you asked for (“${focus}”). These notes cover what it does discuss.`;
}

function paragraph(content: Json[]): Json {
  return { type: "paragraph", content };
}

function timeText(time: string, videoId: string | null): Json[] {
  const seconds = parseTime(time);
  if (seconds === null) return [];
  const space = { type: "text", text: " " };
  if (!videoId) return [{ type: "text", text: ` ${time}` }];
  const href = `${videoUrl(videoId)}&t=${seconds}s`;
  return [space, { type: "text", text: time, marks: [{ type: "link", attrs: { href } }] }];
}
