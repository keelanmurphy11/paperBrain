import { describe, expect, it, vi, afterEach } from "vitest";
import { readHtml, readPage } from "@/lib/podcast/page";

const body = `<p>${"Muscle grows with hard sets. ".repeat(80)}</p>`;

afterEach(() => vi.unstubAllGlobals());

describe("reading an article", () => {
  it("keeps the article and leaves out menus and scripts", () => {
    const page = readHtml(
      `<head><meta property="og:title" content="Sets &amp; reps"><meta property="og:site_name" content="Lab"></head>` +
        `<body><nav>Home Subscribe</nav><script>track()</script><article>${body}</article><aside>Related</aside></body>`
    );
    expect(page).toMatchObject({ title: "Sets & reps", site: "Lab" });
    expect(page.text).toContain("Muscle grows");
    expect(page.text).not.toMatch(/Subscribe|track|Related/);
  });

  it("refuses a paywalled or nearly empty page", () => {
    expect(() => readHtml(`<script type="application/ld+json">{"isAccessibleForFree": false}</script>${body}`)).toThrow(
      /paywall/
    );
    expect(() => readHtml("<body><p>Sign in to read.</p></body>")).toThrow(/PDF/);
  });

  it("says so when a site refuses, and for a PubMed abstract", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 403 }));
    await expect(readPage("https://journal.example/a")).rejects.toThrow(/Upload it as a PDF/);
    await expect(readPage("https://pubmed.ncbi.nlm.nih.gov/123/")).rejects.toThrow(/abstract/);
  });
});
