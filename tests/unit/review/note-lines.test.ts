import { describe, expect, it } from "vitest";
import {
  applySimplified,
  countLostLinks,
  countWords,
  readNoteLines,
  toRequest,
  type DocNode,
} from "@/lib/review/note-lines";
import type { Simplified } from "@/lib/review/simplify";
import type { Json, TipTapDoc } from "@/types";

const text = (words: string, ...marks: DocNode["marks"] & object): DocNode =>
  marks.length ? { type: "text", text: words, marks } : { type: "text", text: words };
const p = (...content: (DocNode | string)[]): DocNode => ({
  type: "paragraph",
  content: content.map((part) => (typeof part === "string" ? text(part) : part)),
});
const li = (...content: DocNode[]): DocNode => ({ type: "listItem", content });
const ul = (...content: DocNode[]): DocNode => ({ type: "bulletList", content });
const h = (words: string): DocNode => ({ type: "heading", attrs: { level: 1 }, content: [text(words)] });
const doc = (...content: DocNode[]): TipTapDoc => ({ type: "doc", content: content as Json[] });
const link = (href: string) => ({ type: "link", attrs: { href } });
const wiki = (noteId: string) => ({ type: "noteLink", attrs: { noteId, title: "x" } });

const source: DocNode = { type: "sourceBlock", attrs: { sourceId: "s1", url: "https://e.com/secret" } };
const image: DocNode = { type: "image", attrs: { src: "https://e.com/private.png" } };

type Lines = Simplified["sections"][number]["lines"];
const simplify = (note: TipTapDoc, ...sections: [number, Lines][]) =>
  applySimplified(readNoteLines(note), {
    sections: sections.map(([id, lines]) => ({ id, lines })),
  }).content;

describe("what is sent", () => {
  it("sends words only, numbered, without sources, images or addresses", () => {
    const note = doc(
      source,
      h("Sets"),
      ul(li(p("Ten sets ", text("here", link("https://e.com/secret"))), ul(li(p("per week"))))),
      image,
      { type: "blockquote", content: [p("A quote")] },
      p()
    );
    const request = toRequest("Strength", readNoteLines(note));
    expect(request).toEqual({
      title: "Strength",
      sections: [
        {
          id: 2,
          lines: [
            { n: 1, kind: "heading", text: "Sets" },
            { n: 2, kind: "bullet", text: "Ten sets here" },
            { n: 3, kind: "sub-bullet", text: "per week" },
          ],
        },
        { id: 4, lines: [{ n: 4, kind: "quote", text: "A quote" }] },
      ],
    });
    expect(JSON.stringify(request)).not.toContain("e.com");
  });
});

describe("putting the answer back", () => {
  it("keeps sources and images in place", () => {
    const note = doc(source, p("One long line"), image, p("Two long lines"));
    expect(
      simplify(
        note,
        [4, [{ kind: "paragraph", text: "Two", from: [2] }]],
        [2, [{ kind: "paragraph", text: "One", from: [1] }]]
      )
    ).toEqual([source, p("One"), image, p("Two")]);
  });

  it("puts links and times back, and merges those of merged lines", () => {
    const note = doc(
      ul(
        li(p("Do ten sets. ", text("12:34", link("https://y/1")))),
        li(p("Ten sets is enough 15:10")),
        li(p("See ", text("Creatine basics", wiki("n1")), " for more"))
      )
    );
    expect(
      simplify(note, [
        1,
        [
          { kind: "bullet", text: "Ten sets is enough", from: [1, 2] },
          { kind: "bullet", text: "Read creatine basics", from: [3] },
        ],
      ])
    ).toEqual([
      ul(
        li(p("Ten sets is enough ", text("12:34", link("https://y/1")), " 15:10")),
        li(p("Read ", text("creatine basics", wiki("n1"))))
      ),
    ]);
  });

  it("doesn't repeat a time that was left in, or mark part of a word", () => {
    const note = doc(p("Wake at 06:30"), p("Eat ", text("in", { type: "bold" }), " the morning"));
    expect(
      simplify(note, [
        1,
        [
          { kind: "paragraph", text: "Wake 06:30", from: [1] },
          { kind: "paragraph", text: "Eat protein", from: [2] },
        ],
      ])
    ).toEqual([p("Wake 06:30"), p("Eat protein")]);
  });

  it("drops lines based on nothing, and keeps a part without a usable answer", () => {
    const note = doc(p("Real point"), image, p("Untouched"));
    expect(
      simplify(note, [
        1,
        [
          { kind: "paragraph", text: "Real", from: [1] },
          { kind: "bullet", text: "Made up", from: [] },
          { kind: "bullet", text: "Wrong part", from: [2] },
        ],
      ])
    ).toEqual([p("Real"), image, p("Untouched")]);
  });

  it("rebuilds headings, numbered and nested lists", () => {
    const note = doc(h("Plan"), p("a b c d"));
    expect(
      simplify(note, [
        1,
        [
          { kind: "heading", text: "Plan", from: [1] },
          { kind: "numbered", text: "a", from: [2] },
          { kind: "sub-bullet", text: "b", from: [2] },
          { kind: "sub-bullet", text: "c", from: [2] },
          { kind: "numbered", text: "d", from: [2] },
        ],
      ])
    ).toEqual([
      h("Plan"),
      { type: "orderedList", content: [li(p("a"), ul(li(p("b")), li(p("c")))), li(p("d"))] },
    ]);
  });
});

it("counts words and links that were left out", () => {
  const before = doc(p("one two ", text("three", link("https://a")), text("four", wiki("n1"))));
  const after = doc(p(text("three", link("https://a"))));
  expect(countWords(before)).toBe(3);
  expect(countLostLinks(before, after)).toBe(1);
});
