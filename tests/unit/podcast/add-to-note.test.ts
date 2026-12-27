import { describe, expect, it } from "vitest";
import { hasResult, withResult } from "@/lib/podcast/add-to-note";
import type { NoteResult } from "@/lib/podcast/types";
import type { TipTapDoc } from "@/types";

const result = {
  blocks: [{ type: "sourceBlock", attrs: { sourceId: "job", url: "https://a.example", title: "A" } }],
  source: { id: "job" },
} as unknown as NoteResult;

const written = { type: "paragraph", content: [{ type: "text", text: "My own words" }] };

describe("adding a summary to a note", () => {
  it("goes after what is written", () => {
    const next = withResult({ type: "doc", content: [written] } as TipTapDoc, result);
    expect(next.content).toEqual([written, ...result.blocks, { type: "paragraph" }]);
    expect(hasResult(next, result)).toBe(true);
  });

  it("replaces an empty note's blank line", () => {
    const next = withResult({ type: "doc", content: [{ type: "paragraph" }] } as TipTapDoc, result);
    expect(next.content).toEqual([...result.blocks, { type: "paragraph" }]);
  });
});
