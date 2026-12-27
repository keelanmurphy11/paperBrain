export type Link =
  | { site: "youtube"; videoId: string }
  | { site: "spotify"; episodeId: string }
  | { site: "apple"; showId: string; episodeId: string | null; country: string; slug: string }
  | { site: "audio"; url: string }
  | { site: "other"; url: string };

/** The link inside pasted or shared text, if there is one. */
export function findUrl(input: string): string | null {
  const match = input.match(/https?:\/\/[^\s<>"']+/i);
  if (match) return match[0].replace(/[).,]+$/, "");
  const bare = input.trim();
  return /^[\w-]+(\.[\w-]+)+\/\S+$/.test(bare) ? `https://${bare}` : null;
}

export function readLink(address: string): Link | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const path = url.pathname.split("/").filter(Boolean);

  if (host === "youtu.be" || host === "youtube.com" || host === "youtube-nocookie.com") {
    const videoId =
      host === "youtu.be"
        ? path[0]
        : ["live", "shorts", "embed", "v"].includes(path[0])
          ? path[1]
          : url.searchParams.get("v");
    if (videoId && /^[\w-]{11}$/.test(videoId)) return { site: "youtube", videoId };
    return { site: "other", url: address };
  }
  if (host === "open.spotify.com") {
    const at = path.indexOf("episode");
    const episodeId = at >= 0 ? path[at + 1] : undefined;
    if (episodeId && /^[A-Za-z0-9]+$/.test(episodeId)) return { site: "spotify", episodeId };
    return { site: "other", url: address };
  }
  if (host === "podcasts.apple.com" || host === "itunes.apple.com") {
    const show = path.find((part) => /^id\d+$/.test(part));
    if (!show) return { site: "other", url: address };
    const name = path[path.indexOf("podcast") + 1] ?? "";
    return {
      site: "apple",
      showId: show.slice(2),
      episodeId: url.searchParams.get("i")?.match(/^\d+$/)?.[0] ?? null,
      country: /^[a-z]{2}$/.test(path[0]) ? path[0] : "us",
      slug: name === show ? "" : safeDecode(name).replace(/-/g, " "),
    };
  }
  if (/\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i.test(url.pathname)) {
    return { site: "audio", url: address };
  }
  return { site: "other", url: address };
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
