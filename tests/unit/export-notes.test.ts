import { expect, it } from "vitest";
import { noteToMarkdown, sanitizeFilename } from "@/lib/export-notes";
import { tiptapToMarkdown } from "@/lib/tiptap-to-markdown";
import type { Note, TipTapDoc } from "@/types";

const sampleDoc: TipTapDoc = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: "Claim" }],
    },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Creatine " },
        { type: "text", marks: [{ type: "bold" }], text: "improves" },
        { type: "text", text: " power output." },
      ],
    },
    {
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: "Details" }],
    },
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "ATP regeneration" }],
            },
          ],
        },
        {
          type: "listItem",
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "text",
                  marks: [{ type: "italic" }],
                  text: "Water retention",
                },
              ],
            },
          ],
        },
      ],
    },
    {
      type: "blockquote",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Evidence is strong in trained athletes." }],
        },
      ],
    },
    {
      type: "paragraph",
      content: [
        {
          type: "text",
          marks: [
            {
              type: "link",
              attrs: { href: "https://example.com/review" },
            },
          ],
          text: "Meta-analysis",
        },
      ],
    },
    {
      type: "image",
      attrs: {
        src: "https://cdn.example.com/chart.webp",
        alt: "Power chart",
      },
    },
    {
      type: "paragraph",
      content: [
        {
          type: "text",
          marks: [
            { type: "noteLink", attrs: { noteId: "abc", title: "Related note" } },
          ],
          text: "Related note",
        },
      ],
    },
    {
      type: "sourceBlock",
      attrs: {
        sourceId: "s1",
        url: "https://pubmed.example/1",
        title: "PubMed study",
      },
    },
  ],
};

it("turns note content into markdown", () => {
  const body = tiptapToMarkdown(sampleDoc);
  for (const expected of [
    "## Claim",
    "**improves**",
    "- ATP regeneration",
    "*Water retention*",
    "> Evidence is strong",
    "[Meta-analysis](https://example.com/review)",
    "![Power chart](https://cdn.example.com/chart.webp)",
    "[[Related note]]",
  ]) {
    expect(body).toContain(expected);
  }
  // Sources are listed in the frontmatter, not repeated in the body.
  expect(body).not.toContain("PubMed");
});

it("exports the title, folder, tags and sources with the note", () => {
  const note: Note = {
    id: "11111111-1111-1111-1111-111111111111",
    title: "Creatine & power",
    content: sampleDoc,
    content_text: "…",
    created_at: "2026-07-19T12:00:00.000Z",
    updated_at: "2026-07-19T12:30:00.000Z",
    user_id: "u1",
    folder_id: null,
  };
  const full = noteToMarkdown({
    note,
    tags: [{ id: "t1", name: "supplements", user_id: "u1" }],
    sources: [
      {
        id: "s1",
        note_id: note.id,
        url: "https://pubmed.example/1",
        title: "PubMed study",
        created_at: "2026-07-19T12:00:00.000Z",
      },
    ],
    folderPath: "Training / Nutrition",
  });
  for (const expected of [
    'title: "Creatine & power"',
    "folder: Training / Nutrition",
    "  - supplements",
    "PubMed study",
    "https://pubmed.example/1",
    "# Creatine & power",
  ]) {
    expect(full).toContain(expected);
  }
});

it("makes safe file names", () => {
  expect(sanitizeFilename("What? A/B: test")).toBe("What- A-B- test");
  expect(sanitizeFilename("   ")).toBe("untitled");
});
