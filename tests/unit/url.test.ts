import { describe, expect, it } from "vitest";
import { getUrlHostname, isSafePublicHttpUrl, normalizeUrl } from "@/lib/url";

describe("url helpers", () => {
  it("adds https when it is missing", () => {
    expect(normalizeUrl(" example.com/a ")).toBe("https://example.com/a");
    expect(normalizeUrl("http://example.com")).toBe("http://example.com");
    expect(normalizeUrl("  ")).toBe("");
  });

  it("reads the site name", () => {
    expect(getUrlHostname("https://www.youtube.com/watch?v=1")).toBe("youtube.com");
  });

  it.each([
    "http://localhost:3000",
    "http://127.0.0.1",
    "http://10.0.0.4",
    "http://192.168.1.1",
    "http://172.16.0.1",
    "http://169.254.169.254/latest/meta-data",
    "http://printer.local",
    "ftp://example.com",
    "not a url",
  ])("does not let the server fetch %s", (url) => {
    expect(isSafePublicHttpUrl(url)).toBe(false);
  });

  it("allows public pages", () => {
    expect(isSafePublicHttpUrl("https://open.spotify.com/episode/1")).toBe(true);
  });
});
