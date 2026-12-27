/**
 * Sizes of note images seen on this device, so a note can keep the right space
 * free and its text doesn't move when an image arrives.
 */
const STORAGE_KEY = "paperbrain-image-sizes";
const MAX_SIZES = 300;

export type ImageSize = { width: number; height: number };

let sizes: Map<string, ImageSize> | null = null;

function load(): Map<string, ImageSize> {
  if (sizes) return sizes;
  try {
    sizes = new Map(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]"));
  } catch {
    sizes = new Map();
  }
  return sizes;
}

export function knownImageSize(src: string): ImageSize | undefined {
  return load().get(src);
}

export function rememberImageSize(src: string, size: ImageSize): void {
  // blob: addresses only exist until the upload is done
  if (!src.startsWith("http") || !size.width || !size.height) return;
  const known = load();
  if (known.has(src)) return;
  known.set(src, size);
  for (const oldest of known.keys()) {
    if (known.size <= MAX_SIZES) break;
    known.delete(oldest);
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...known]));
  } catch {
    // Storage full or blocked: still known until the app closes
  }
}
