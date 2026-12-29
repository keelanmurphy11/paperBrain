import { describe, expect, it } from "vitest";
import { freeFolderName } from "@/lib/folders-api";
import { extractPageTitle, linkAddress } from "@/lib/url";

describe("small fixes", () => {
  it("makes typed links open outside the app", () => {
    expect(linkAddress("example.org/x")).toBe("https://example.org/x");
    expect(linkAddress("localhost:3000")).toBe("https://localhost:3000");
    expect(linkAddress("mailto:a@b.ie")).toBe("mailto:a@b.ie");
    expect(linkAddress("javascript:alert(1)")).toBeNull();
    expect(linkAddress("   ")).toBeNull();
  });

  it("keeps the whole page title", () => {
    const html = `<meta property="og:title" content="What's next &amp;lt;3">`;
    expect(extractPageTitle(html)).toBe("What's next &lt;3");
    expect(extractPageTitle("<title> A\n B </title>")).toBe("A B");
  });

  it("finds a free folder name", () => {
    expect(freeFolderName("New folder", ["new folder", "New folder 2"])).toBe("New folder 3");
    expect(freeFolderName("Work", [])).toBe("Work");
  });
});
