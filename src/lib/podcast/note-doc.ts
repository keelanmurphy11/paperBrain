import type { Notes } from "@/lib/podcast/notes";
import { parseTime } from "@/lib/podcast/time";
import { isWritten, type Episode, type NoteResult, type SourceKind } from "@/lib/podcast/types";
import { videoUrl } from "@/lib/podcast/youtube";
import type { Json } from "@/types";

/** Lay the notes out for a Paperbrain note: the source first, then the bullets. */
export function buildNote(options: {
  episode: Episode;
  focus: string;
  notes: Notes;
  /** Set when the times match this YouTube video, so they can link into it. */
  videoId: string | null;
  sourceId: string;
}): Omit<NoteResult, "heard"> {
  const { episode, focus, notes, videoId, sourceId } = options;
  const sourceTitle = episode.show ? `${episode.show}: ${episode.title}` : episode.title;
  const content: Json[] = [
    { type: "sourceBlock", attrs: { sourceId, url: episode.url, title: sourceTitle } },
  ];
  const lines: string[] = [];

  const caveat = focusCaveat(focus, notes.focus_match, episode.kind ?? "podcast");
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
    blocks: content,
    contentText: lines.join("\n"),
    source: {
      id: sourceId,
      url: episode.url,
      title: sourceTitle,
      source_type: SOURCE_TYPES[episode.kind ?? "podcast"],
      show_name: episode.show,
      episode_title: episode.title,
      guests: notes.people,
      published_on: episode.publishedOn,
    },
    tags: notes.tags,
  };
}

const SOURCE_TYPES = {
  podcast: "podcast",
  video: "video",
  study: "article",
  article: "article",
} as const;

function focusCaveat(focus: string, match: Notes["focus_match"], kind: SourceKind): string | null {
  if (!focus || match === "good") return null;
  const amount = match === "none" ? "doesn’t cover" : "says little about";
  const what = isWritten(kind) ? kind : kind === "video" ? "video" : "episode";
  return `This ${what} ${amount} what you asked for (“${focus}”). These notes cover what it does discuss.`;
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
