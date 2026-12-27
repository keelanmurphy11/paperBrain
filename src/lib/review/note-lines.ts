import type { LineKind, Simplified, SimplifyRequest } from "@/lib/review/simplify";
import type { Json, TipTapDoc } from "@/types";

/**
 * Turns a note into numbered lines for the AI, and its answer back into a note.
 * Only words are sent. Sources, images and code stay where they are, and links
 * and times are put back on the lines they came from.
 */

type Mark = { type: string; attrs?: Record<string, unknown> };
export type DocNode = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Mark[];
  content?: DocNode[];
};

type Kept = {
  text: string;
  marks: Mark[];
  /** Added to the end of the line when the new wording doesn't contain it. */
  required: boolean;
};
type Line = { n: number; kind: LineKind; text: string; level?: number; kept: Kept[] };
type Section = { id: number; blocks: DocNode[]; lines: Line[] };
type Piece = Section | { fixed: DocNode };

export type NoteLines = { pieces: Piece[] };

const FIXED = new Set(["sourceBlock", "image", "codeBlock", "horizontalRule"]);
const LINK_MARKS = new Set(["link", "noteLink"]);
const TIME_AT_END = /(?:^|\s)((?:\d{1,2}:)?\d{1,2}:\d{2})$/;

function holdsFixed(node: DocNode): boolean {
  return FIXED.has(node.type ?? "") || (node.content ?? []).some(holdsFixed);
}

export function readNoteLines(doc: TipTapDoc): NoteLines {
  const pieces: Piece[] = [];
  let section: Section | null = null;
  let n = 0;

  const read = (node: DocNode, kind: LineKind, lines: Line[]) => {
    switch (node.type) {
      case "bulletList":
      case "orderedList": {
        const nested = kind !== "paragraph" && kind !== "quote";
        const itemKind = nested ? "sub-bullet" : node.type === "orderedList" ? "numbered" : "bullet";
        for (const item of node.content ?? []) {
          for (const child of item.content ?? []) read(child, itemKind, lines);
        }
        return;
      }
      case "blockquote":
        for (const child of node.content ?? []) read(child, "quote", lines);
        return;
      default: {
        const text = lineText(node);
        if (!text) return;
        lines.push({
          n: ++n,
          kind: node.type === "heading" ? "heading" : kind,
          text,
          level: node.type === "heading" ? Number(node.attrs?.level ?? 2) : undefined,
          kept: keptParts(node, text),
        });
      }
    }
  };

  for (const block of (doc.content ?? []) as DocNode[]) {
    if (holdsFixed(block)) {
      pieces.push({ fixed: block });
      section = null;
      continue;
    }
    if (!section) {
      section = { id: pieces.length + 1, blocks: [], lines: [] };
      pieces.push(section);
    }
    section.blocks.push(block);
    read(block, "paragraph", section.lines);
  }
  return { pieces };
}

function lineText(node: DocNode): string {
  return (node.content ?? [])
    .map((child) => (child.type === "hardBreak" ? " " : (child.text ?? "")))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function keptParts(node: DocNode, text: string): Kept[] {
  const kept: Kept[] = [];
  for (const child of node.content ?? []) {
    const words = child.text?.replace(/\s+/g, " ").trim();
    if (!words || !child.marks?.length) continue;
    const required = child.marks.some((mark) => LINK_MARKS.has(mark.type));
    kept.push({ text: words, marks: child.marks, required });
  }
  const time = text.match(TIME_AT_END)?.[1];
  if (time && !kept.some((part) => part.required && part.text === time)) {
    kept.push({ text: time, marks: [], required: true });
  }
  return kept;
}

const isSection = (piece: Piece): piece is Section => "lines" in piece;

export function toRequest(title: string, { pieces }: NoteLines): SimplifyRequest {
  return {
    title: title.slice(0, 1000),
    sections: pieces.flatMap((piece) =>
      isSection(piece) && piece.lines.length
        ? [{ id: piece.id, lines: piece.lines.map(({ n, kind, text }) => ({ n, kind, text })) }]
        : []
    ),
  };
}

/** Put the AI's lines in place of the note's own. */
export function applySimplified({ pieces }: NoteLines, answer: Simplified): TipTapDoc {
  const content = pieces.flatMap((piece) => {
    if (!isSection(piece)) return [piece.fixed];
    const byNumber = new Map(piece.lines.map((line) => [line.n, line]));
    const lines = answer.sections
      .filter(({ id }) => id === piece.id)
      .flatMap((section) => section.lines)
      .map((line) => ({
        kind: line.kind,
        text: line.text.replace(/\s+/g, " ").replace(/^[-•*]\s+/, "").trim(),
        from: [...new Set(line.from)].flatMap((n) => byNumber.get(n) ?? []),
      }))
      // A line based on nothing in the note was made up
      .filter((line) => line.text && (line.from.length || line.kind === "heading"));
    // Nothing usable for this part, so it stays as it was
    if (!lines.some((line) => line.kind !== "heading")) return piece.blocks;
    return toBlocks(lines);
  });
  return { type: "doc", content: content as Json[] };
}

function toBlocks(lines: { kind: LineKind; text: string; from: Line[] }[]): DocNode[] {
  const blocks: DocNode[] = [];
  const used = new Set<Kept>();
  for (const { kind, text, from } of lines) {
    // A line split in two shows its time once
    const kept = from.flatMap((line) => line.kept).filter((part) => !used.has(part));
    const inline = inlineContent(text, kept);
    kept.filter((part) => part.required).forEach((part) => used.add(part));
    const paragraph: DocNode = { type: "paragraph", content: inline };
    const last = blocks.at(-1);

    if (kind === "heading") {
      const level = from.find((line) => line.level)?.level ?? 2;
      blocks.push({ type: "heading", attrs: { level }, content: inline });
    } else if (kind === "paragraph") {
      blocks.push(paragraph);
    } else if (kind === "quote") {
      if (last?.type === "blockquote") last.content!.push(paragraph);
      else blocks.push({ type: "blockquote", content: [paragraph] });
    } else {
      const item: DocNode = { type: "listItem", content: [paragraph] };
      const inList = last?.type === "bulletList" || last?.type === "orderedList";
      if (kind === "sub-bullet" && inList) {
        const parent = last.content!.at(-1)!;
        const nested = parent.content!.at(-1)!;
        if (nested.type === "bulletList") nested.content!.push(item);
        else parent.content!.push({ type: "bulletList", content: [item] });
        continue;
      }
      const type = kind === "numbered" ? "orderedList" : "bulletList";
      if (last?.type === type) last.content!.push(item);
      else blocks.push({ type, content: [item] });
    }
  }
  return blocks;
}

function inlineContent(text: string, kept: Kept[]): DocNode[] {
  let parts: (DocNode & { taken?: boolean })[] = [{ type: "text", text }];
  // Links first, so that bold text can't take their place
  for (const part of [...kept].sort((a, b) => Number(b.required) - Number(a.required))) {
    const index = parts.findIndex((node) => !node.taken && findWords(node.text!, part.text) >= 0);
    const node = { type: "text", marks: part.marks, taken: true };
    if (index < 0) {
      if (part.required) parts.push({ type: "text", text: " " }, { ...node, text: part.text });
      continue;
    }
    const whole = parts[index].text!;
    const start = findWords(whole, part.text);
    const end = start + part.text.length;
    parts = [
      ...parts.slice(0, index),
      { type: "text", text: whole.slice(0, start) },
      { ...node, text: whole.slice(start, end) },
      { type: "text", text: whole.slice(end) },
      ...parts.slice(index + 1),
    ].filter((piece) => piece.text);
  }
  const joined: DocNode[] = [];
  for (const { text: words, marks } of parts) {
    const last = joined.at(-1);
    // The editor expects plain text side by side to be one piece
    if (!marks?.length && last && !last.marks) last.text += words!;
    else joined.push({ type: "text", text: words, ...(marks?.length ? { marks } : {}) });
  }
  return joined;
}

/** Where whole words start in a text, or -1. */
function findWords(text: string, words: string): number {
  const inWord = /[\p{L}\p{N}:]/u;
  const haystack = text.toLowerCase();
  const needle = words.toLowerCase();
  // Rare letters change length in lower case, and would shift the position
  if (haystack.length !== text.length || needle.length !== words.length) return text.indexOf(words);
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
    const before = haystack[at - 1] ?? "";
    const after = haystack[at + needle.length] ?? "";
    if (
      !(inWord.test(before) && inWord.test(needle[0])) &&
      !(inWord.test(after) && inWord.test(needle.at(-1)!))
    ) {
      return at;
    }
  }
  return -1;
}

export function countWords(doc: TipTapDoc): number {
  return readNoteLines(doc)
    .pieces.flatMap((piece) => (isSection(piece) ? piece.lines : []))
    .reduce((sum, line) => sum + line.text.split(" ").length, 0);
}

/** Links to pages and notes in the first version that the second doesn't have. */
export function countLostLinks(before: TipTapDoc, after: TipTapDoc): number {
  const kept = linkTargets(after);
  return [...linkTargets(before)].filter((target) => !kept.has(target)).length;
}

function linkTargets(doc: TipTapDoc): Set<string> {
  const targets = new Set<string>();
  const walk = (node: DocNode) => {
    for (const mark of node.marks ?? []) {
      if (LINK_MARKS.has(mark.type)) targets.add(String(mark.attrs?.href ?? mark.attrs?.noteId));
    }
    node.content?.forEach(walk);
  };
  walk(doc as DocNode);
  return targets;
}
