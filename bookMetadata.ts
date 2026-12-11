import { normalizeIsbn } from "@shared/points";

export type BookMetadata = {
  title: string;
  author: string;
  category?: string;
  coverUrl?: string;
};

export function suggestBookCategory(subjects: string[]): string | undefined {
  const text = subjects.join(" ").toLocaleLowerCase();
  const rules: Array<[string, RegExp]> = [
    ["親子童書", /children|juvenile|young adult|picture book|童書|兒童|親子/u],
    ["文學小說", /fiction|novel|literature|poetry|drama|短篇|小說|文學|詩/u],
    ["自然科普", /science|nature|biology|physics|chemistry|mathematics|technology|科學|自然|生物|物理|化學/u],
    ["心理成長", /psychology|self.help|personal development|mental health|心理|自我成長|心靈/u],
    ["生活風格", /cooking|food|health|home|garden|travel|design|lifestyle|生活|料理|健康|旅遊|設計/u],
  ];
  return rules.find(([, pattern]) => pattern.test(text))?.[0];
}

function cleanMetadata(title?: string, authors?: string[], subjects?: string[], coverUrl?: string): BookMetadata | null {
  const normalizedTitle = title?.trim();
  if (!normalizedTitle) return null;
  const author = authors?.map((name) => name.trim()).filter(Boolean).join("、") ?? "";
  const category = suggestBookCategory(subjects ?? []);
  const secureCoverUrl = coverUrl?.startsWith("http://") ? `https://${coverUrl.slice(7)}` : coverUrl;
  return { title: normalizedTitle, author, ...(category ? { category } : {}), ...(secureCoverUrl ? { coverUrl: secureCoverUrl } : {}) };
}

async function fetchJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { headers: { Accept: "application/json" }, signal });
  if (!response.ok) throw new Error(`書目服務回應 ${response.status}`);
  return await response.json();
}

function googleMetadata(data: unknown, isbn: string): BookMetadata | null {
  if (!data || typeof data !== "object") return null;
  const items = (data as { items?: Array<{ volumeInfo?: { title?: string; authors?: string[]; categories?: string[]; imageLinks?: { thumbnail?: string; smallThumbnail?: string }; industryIdentifiers?: Array<{ type?: string; identifier?: string }> } }> }).items;
  const volume = items?.[0]?.volumeInfo;
  if (!volume) return null;
  const identifiers = volume.industryIdentifiers;
  if (identifiers?.length && !identifiers.some((item) => normalizeIsbn(item.identifier ?? "") === isbn)) return null;
  return cleanMetadata(volume.title, volume.authors, volume.categories, volume.imageLinks?.thumbnail ?? volume.imageLinks?.smallThumbnail);
}

function openLibraryMetadata(data: unknown, isbn: string): BookMetadata | null {
  if (!data || typeof data !== "object") return null;
  const book = (data as Record<string, { title?: string; subtitle?: string; authors?: Array<{ name?: string }>; subjects?: Array<{ name?: string }>; cover?: { large?: string; medium?: string; small?: string } }>)[`ISBN:${isbn}`];
  if (!book) return null;
  const authors = book.authors?.map((author) => author.name ?? "") ?? [];
  const subjects = book.subjects?.map((subject) => subject.name ?? "") ?? [];
  return cleanMetadata([book.title, book.subtitle].filter(Boolean).join("："), authors, subjects, book.cover?.large ?? book.cover?.medium ?? book.cover?.small);
}

export async function lookupBookByIsbn(rawIsbn: string): Promise<BookMetadata | null> {
  const isbn = normalizeIsbn(rawIsbn);
  if (!/^(\d{13}|\d{9}[\dX])$/.test(isbn)) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    try {
      const query = new URLSearchParams({ q: `isbn:${isbn}`, maxResults: "1", printType: "books", fields: "items(volumeInfo(title,authors,categories,imageLinks,industryIdentifiers))" });
      const metadata = googleMetadata(await fetchJson(`https://www.googleapis.com/books/v1/volumes?${query}`, controller.signal), isbn);
      if (metadata) return metadata;
    } catch { /* Try Open Library if Google Books is unreachable or has no matching result. */ }
    if (controller.signal.aborted) return null;

    try {
      const query = new URLSearchParams({ bibkeys: `ISBN:${isbn}`, jscmd: "data", format: "json" });
      return openLibraryMetadata(await fetchJson(`https://openlibrary.org/api/books?${query}`, controller.signal), isbn);
    } catch {
      return null;
    }
  } finally {
    clearTimeout(timeout);
  }
}
