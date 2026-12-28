import { applyNoteOrder } from "@/lib/arrange";
import type { Json, Note, NoteSummary, TipTapDoc } from "@/types";

export const EMPTY_DOC: TipTapDoc = {
  type: "doc",
  content: [{ type: "paragraph" }],
};

/** "manual" is the order notes were dragged into. */
export type NoteSortMode = "manual" | "updated" | "created" | "title";

export const NOTE_SORT_LABELS: Record<NoteSortMode, string> = {
  manual: "My order",
  updated: "Last edited",
  created: "Date created",
  title: "Title A–Z",
};

export function getNotePreview(contentText: string, max = 120): string {
  const trimmed = contentText.replace(/\s+/g, " ").trim();
  if (!trimmed) return "Empty note";
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

/** First durable image URL in TipTap JSON (skips transient blob: uploads). */
export function getFirstNoteImageSrc(
  content: TipTapDoc | Json | null | undefined
): string | null {
  if (!content || typeof content !== "object") return null;

  function walk(node: unknown): string | null {
    if (!node || typeof node !== "object") return null;
    const n = node as {
      type?: string;
      attrs?: { src?: unknown };
      content?: unknown[];
    };

    if (n.type === "image") {
      const src = n.attrs?.src;
      if (typeof src === "string" && src && !src.startsWith("blob:")) {
        return src;
      }
    }

    if (Array.isArray(n.content)) {
      for (const child of n.content) {
        const found = walk(child);
        if (found) return found;
      }
    }
    return null;
  }

  return walk(content);
}

export function sortNotes(
  notes: NoteSummary[],
  mode: NoteSortMode,
  order: string[] = []
): NoteSummary[] {
  const next = [...notes];
  switch (mode) {
    case "manual":
      return applyNoteOrder(notes, order);
    case "created":
      return next.sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    case "title":
      return next.sort((a, b) => {
        const ta = (a.title.trim() || "Untitled").toLocaleLowerCase();
        const tb = (b.title.trim() || "Untitled").toLocaleLowerCase();
        return ta.localeCompare(tb);
      });
    case "updated":
    default:
      return next.sort(
        (a, b) =>
          new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      );
  }
}

export function isTipTapDoc(value: unknown): value is TipTapDoc {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    (value as TipTapDoc).type === "doc"
  );
}

export function toNoteSummary(note: Note): NoteSummary {
  return {
    id: note.id,
    title: note.title,
    created_at: note.created_at,
    updated_at: note.updated_at,
    user_id: note.user_id,
    folder_id: note.folder_id,
    preview: note.content_text.trimStart().slice(0, 300),
    thumbnail: getFirstNoteImageSrc(note.content),
  };
}

type DocNode = {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
};

/** Rebuild a document, changing or dropping (null) nodes along the way. */
function mapDoc(node: DocNode, change: (node: DocNode) => DocNode | null): DocNode {
  if (!Array.isArray(node.content)) return node;
  const content: DocNode[] = [];
  for (const child of node.content) {
    const next = change(child);
    if (next) content.push(mapDoc(next, change));
  }
  return { ...node, content };
}

/** Images still uploading only exist in this browser tab, so they aren't saved. */
export function withoutPendingUploads(doc: TipTapDoc): TipTapDoc {
  return mapDoc(doc as DocNode, (node) =>
    node.type === "image" && node.attrs?.uploading === true ? null : node
  ) as TipTapDoc;
}

export type SourceBlock = { id: string; url: string; title: string | null };

/** The sources shown inside a note, in order and without repeats. */
export function collectSourceBlocks(doc: unknown): SourceBlock[] {
  const blocks = new Map<string, SourceBlock>();
  mapDoc({ content: [doc as DocNode] }, (node) => {
    const id = node.attrs?.sourceId;
    if (node.type === "sourceBlock" && typeof id === "string" && !blocks.has(id)) {
      blocks.set(id, {
        id,
        url: String(node.attrs?.url ?? ""),
        title: (node.attrs?.title as string | null) ?? null,
      });
    }
    return node;
  });
  return Array.from(blocks.values());
}

/** Give every source a new id, for a copy of a note. */
export function withNewSourceIds(doc: unknown): {
  content: TipTapDoc;
  newIds: Map<string, string>;
} {
  const newIds = new Map(
    collectSourceBlocks(doc).map(({ id }) => [id, crypto.randomUUID()])
  );
  const content = mapDoc(doc as DocNode, (node) => {
    const newId = newIds.get(String(node.attrs?.sourceId));
    return node.type === "sourceBlock" && newId
      ? { ...node, attrs: { ...node.attrs, sourceId: newId } }
      : node;
  }) as TipTapDoc;
  return { content, newIds };
}

/** Same JSON value. Key order and undefined values don't count. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (!sameJson(left[key], right[key])) return false;
  }
  return true;
}
