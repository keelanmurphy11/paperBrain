import { plainText } from "@/lib/podcast/feed";
import { safeFetch } from "@/lib/podcast/safe-fetch";
import { PodcastError, type Episode, type SourceKind } from "@/lib/podcast/types";
import { decodeBasicHtmlEntities } from "@/lib/url";

/** A study or article: its words, or the address of its PDF. */
export type Page =
  | { kind: "text"; text: string; title: string; site: string | null; publishedOn: string | null }
  | { kind: "pdf"; url: string; title: string };

/** Less than this is a preview, a cookie notice or a page built by script. */
const ENOUGH_TEXT = 1_500;
const MAX_TEXT = 150_000;
const MAX_HTML = 3_000_000;

const UPLOAD = "Upload it as a PDF instead.";

/** Read the whole article, or say why not. Never returns a guess. */
export async function readPage(url: string): Promise<Page> {
  if (/(^|\.)pubmed\.ncbi\.nlm\.nih\.gov$/.test(new URL(url).hostname)) {
    throw new PodcastError(
      "A PubMed page only has the abstract. Paste the free full text link from it, or upload the PDF."
    );
  }
  const response = await safeFetch(url, { timeoutMs: 20_000 }).catch(() => null);
  if (!response) throw new PodcastError(`Couldn’t open that link. Check it, or ${UPLOAD.toLowerCase()}`);
  if ([401, 402, 403, 429].includes(response.status)) {
    await response.body?.cancel();
    throw new PodcastError(`That site won’t let the page be read. ${UPLOAD}`);
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new PodcastError(`That page couldn’t be opened (${response.status}). Check the link.`);
  }
  const type = response.headers.get("content-type") ?? "";
  const finalUrl = response.url || url;
  if (type.includes("application/pdf")) {
    await response.body?.cancel();
    const name = decodeURIComponent(new URL(finalUrl).pathname.split("/").pop() ?? "");
    return { kind: "pdf", url: finalUrl, title: name.replace(/\.pdf$/i, "") || "PDF" };
  }
  if (!/html|xml|text\/plain/.test(type)) {
    await response.body?.cancel();
    throw new PodcastError("That link isn’t an article or a PDF.");
  }
  return readHtml(await readLimited(response));
}

async function readLimited(response: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (response.body) {
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
      size += chunk.byteLength;
      if (size >= MAX_HTML) break;
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function readHtml(html: string): Extract<Page, { kind: "text" }> {
  if (/"isAccessibleForFree"\s*:\s*"?false/i.test(html)) {
    throw new PodcastError(`That article is behind a paywall. ${UPLOAD}`);
  }
  const stripped = html.replace(
    /<(script|style|noscript|svg|nav|header|footer|aside|form|template)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi,
    " "
  );
  // The longest <article> or <main>, so menus and related links stay out.
  const bodies = [...stripped.matchAll(/<(article|main)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)]
    .map((match) => words(match[2]))
    .sort((a, b) => b.length - a.length);
  let text = bodies[0] ?? "";
  if (text.length < ENOUGH_TEXT) text = words(stripped.replace(/^[\s\S]*?<body\b[^>]*>/i, ""));
  if (text.length < ENOUGH_TEXT) {
    throw new PodcastError(
      `Couldn’t read the whole article from that page. It may need a sign-in. ${UPLOAD}`
    );
  }
  const title = meta(html, "citation_title") ?? meta(html, "og:title") ?? tagTitle(html) ?? "Article";
  const date = (meta(html, "article:published_time") ?? meta(html, "citation_publication_date") ?? "")
    .replace(/\//g, "-")
    .slice(0, 10);
  return {
    kind: "text",
    text: text.slice(0, MAX_TEXT),
    title: title.slice(0, 500),
    site: (meta(html, "citation_journal_title") ?? meta(html, "og:site_name"))?.slice(0, 300) ?? null,
    publishedOn: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
  };
}

function words(html: string): string {
  return decodeBasicHtmlEntities(
    html
      .replace(/<\/(p|div|li|h[1-6]|tr|section)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
  )
    .replace(/[^\S\n]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

function meta(html: string, name: string): string | null {
  const tag = (html.match(/<meta\b[^>]*>/gi) ?? []).find((one) =>
    new RegExp(`(?:property|name)=["']${name}["']`, "i").test(one)
  );
  const content = tag?.match(/content="([^"]*)"/i)?.[1] ?? tag?.match(/content='([^']*)'/i)?.[1];
  return content ? decodeBasicHtmlEntities(content).trim() || null : null;
}

function tagTitle(html: string): string | null {
  const title = plainText(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  return title ? decodeBasicHtmlEntities(title) : null;
}

/** The study or article behind a link, checked to be readable before starting. */
export async function findWritten(url: string, kind: SourceKind): Promise<Episode> {
  const page = await readPage(url);
  return {
    kind,
    title: page.title,
    show: page.kind === "text" ? page.site : null,
    url,
    publishedOn: page.kind === "text" ? page.publishedOn : null,
    seconds: null,
    description: null,
    routes: [{ kind: "page", url }],
  };
}
