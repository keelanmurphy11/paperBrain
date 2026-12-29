export function normalizeUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/**
 * The address a link in a note opens, or null when it isn't one. Links typed
 * without https:// would otherwise point inside the app.
 */
export function linkAddress(href: string): string | null {
  const trimmed = href.trim();
  if (/^(mailto|tel):/i.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(trimmed) && !/^https?:/i.test(trimmed)) return null;
  try {
    const url = normalizeUrl(trimmed);
    return new URL(url).hostname ? url : null;
  } catch {
    return null;
  }
}

export function getUrlHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function getFaviconUrl(url: string): string {
  const hostname = getUrlHostname(url);
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=32`;
}

/** Block obviously private / local targets for the title-fetch route. */
export function isSafePublicHttpUrl(urlString: string): boolean {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return false;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return false;
  }

  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }

  // IPv4 private / link-local / loopback
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const parts = ipv4.slice(1).map(Number);
    if (parts.some((n) => n > 255)) return false;
    const [a, b] = parts;
    if (a === 10) return false;
    if (a === 127) return false;
    if (a === 192 && b === 168) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
  }

  return true;
}

export function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (whole, n) => character(Number(n)) ?? whole)
    .replace(/&#x([0-9a-f]+);/gi, (whole, n) => character(parseInt(n, 16)) ?? whole)
    // Last, so that "&amp;lt;" becomes "&lt;" and not "<"
    .replace(/&amp;/g, "&");
}

function character(code: number): string | null {
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : null;
}

/** The title of a web page, preferring the one it gives for sharing. */
export function extractPageTitle(html: string): string | null {
  for (const [tag] of html.matchAll(/<meta\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi)) {
    if (!/\b(?:property|name)\s*=\s*["']?og:title\b/i.test(tag)) continue;
    // Up to the same kind of quote, or a title would end at its apostrophe
    const content = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const title = tidy(content?.[1] ?? content?.[2]);
    if (title) return title;
  }
  return tidy(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
}

function tidy(title: string | undefined): string | null {
  return decodeBasicHtmlEntities(title ?? "").replace(/\s+/g, " ").trim() || null;
}
