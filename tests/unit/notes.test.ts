import { expect, it } from "vitest";
import {
  collectSourceBlocks,
  sameJson,
  withNewSourceIds,
  withoutPendingUploads,
} from "@/lib/notes";
import type { TipTapDoc } from "@/types";

const doc = (...content: object[]) => ({ type: "doc", content }) as TipTapDoc;
const image = (attrs: object) => ({ type: "image", attrs });
const source = (sourceId: string) => ({
  type: "sourceBlock",
  attrs: { sourceId, url: "https://example.com", title: null },
});

it("leaves out only images that are still uploading", () => {
  const kept = image({ src: "https://example.com/1.png", uploading: false });
  // A picture that failed to upload long ago stays until someone removes it
  const old = image({ src: "blob:old", uploading: false });
  const pending = image({ src: "blob:new", uploading: true });
  expect(withoutPendingUploads(doc(kept, old, pending))).toEqual(doc(kept, old));
});

it("gives a copied note its own sources", () => {
  const original = doc(source("a"), { type: "blockquote", content: [source("b")] });
  const { content, newIds } = withNewSourceIds(original);
  expect(collectSourceBlocks(content).map((block) => block.id)).toEqual([
    newIds.get("a"),
    newIds.get("b"),
  ]);
  expect(collectSourceBlocks(original).map((block) => block.id)).toEqual(["a", "b"]);
});

it("compares documents the way the database stores them", () => {
  expect(sameJson({ a: 1, b: undefined, c: [1, 2] }, { c: [1, 2], a: 1 })).toBe(true);
  expect(sameJson([1, 2], [2, 1])).toBe(false);
  expect(sameJson({ a: null }, {})).toBe(false);
});
