const SOURCE = "https://feed.petaxa.com/bookmarks.json";
const MAX_ITEMS = 50;
export interface Bookmark {
  id: string;
  url: string;
  title: string;
  created: number;
  comment: string;
  image: string | null;
}

function publicUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !/\.[a-z][a-z0-9-]*$/i.test(url.hostname) ||
      /(?:^|\.)(?:localhost|local|internal|home\.arpa)$/i.test(url.hostname)
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}

export function parseBookmarks(data: unknown): Bookmark[] {
  if (!data || typeof data !== "object" || !("bookmarks" in data) || !Array.isArray(data.bookmarks))
    throw Error("Invalid bookmarks");
  const items: Bookmark[] = [];
  const seen = new Set<string>();
  for (const entry of data.bookmarks.slice(0, MAX_ITEMS)) {
    if (!entry || typeof entry !== "object") continue;
    const { id, url, title, created, comment, image } = entry as Partial<Bookmark>;
    const href = publicUrl(url);
    if (
      !href ||
      typeof id !== "string" ||
      !id ||
      seen.has(id) ||
      typeof created !== "number" ||
      !Number.isSafeInteger(created) ||
      !Number.isFinite(new Date(created * 1000).getTime()) ||
      typeof comment !== "string"
    )
      continue;
    items.push({
      id,
      url: href,
      title: typeof title === "string" && title.trim() ? title.trim() : href,
      created,
      comment,
      image: publicUrl(image),
    });
    seen.add(id);
  }
  return items;
}

export async function fetchBookmarks(signal: AbortSignal) {
  const response = await fetch(SOURCE, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw Error("Bookmarks unavailable");
  return parseBookmarks(await response.json());
}
