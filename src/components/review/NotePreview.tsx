import { Fragment, type ReactNode } from "react";
import type { DocNode } from "@/lib/review/note-lines";
import type { TipTapDoc } from "@/types";
import { cn } from "@/lib/utils";

/** A note to read, not edit. Links don't open, and sources and images are only named. */
export function NotePreview({ doc }: { doc: TipTapDoc }) {
  return <div className="note-editor !min-h-0 break-words">{children(doc as DocNode)}</div>;
}

function children(node: DocNode): ReactNode {
  return node.content?.map((child, index) => <Fragment key={index}>{render(child)}</Fragment>);
}

function render(node: DocNode): ReactNode {
  switch (node.type) {
    case "text":
      return inline(node);
    case "hardBreak":
      return <br />;
    case "heading":
      return node.attrs?.level === 1 ? <h1>{children(node)}</h1> : <h2>{children(node)}</h2>;
    case "bulletList":
      return <ul>{children(node)}</ul>;
    case "orderedList":
      return <ol>{children(node)}</ol>;
    case "listItem":
      return <li>{children(node)}</li>;
    case "blockquote":
      return <blockquote>{children(node)}</blockquote>;
    case "codeBlock":
      return (
        <pre className="overflow-x-auto">
          <code>{children(node)}</code>
        </pre>
      );
    case "horizontalRule":
      return <hr className="my-3 border-border-subtle" />;
    case "sourceBlock":
      return <Placeholder>Source: {String(node.attrs?.title || node.attrs?.url || "link")}</Placeholder>;
    case "image":
      return <Placeholder>Image</Placeholder>;
    default:
      return <p>{children(node)}</p>;
  }
}

function Placeholder({ children: label }: { children: ReactNode }) {
  return (
    <p className="truncate rounded-md border border-border-subtle px-2 py-1 text-[13px] text-muted">
      {label}
    </p>
  );
}

function inline({ text, marks = [] }: DocNode): ReactNode {
  const has = (type: string) => marks.some((mark) => mark.type === type);
  return (
    <span
      className={cn(
        has("bold") && "font-semibold",
        has("italic") && "italic",
        has("strike") && "line-through",
        has("code") && "font-mono text-[0.9em]",
        has("link") && "note-link",
        has("noteLink") && "note-internal-link"
      )}
    >
      {text}
    </span>
  );
}
