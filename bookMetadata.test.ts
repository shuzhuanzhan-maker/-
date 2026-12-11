import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupBookByIsbn, suggestBookCategory } from "./bookMetadata";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("book metadata lookup", () => {
  it("maps common book subjects to the shelf categories", () => {
    expect(suggestBookCategory(["Fiction", "Japanese literature"])).toBe("文學小說");
    expect(suggestBookCategory(["Science fiction"])).toBe("文學小說");
    expect(suggestBookCategory(["Juvenile fiction"])).toBe("親子童書");
    expect(suggestBookCategory(["Psychology", "Self-help"])).toBe("心理成長");
    expect(suggestBookCategory(["Natural history", "Science"])).toBe("自然科普");
    expect(suggestBookCategory(["Cooking", "Lifestyle"])).toBe("生活風格");
    expect(suggestBookCategory(["Unknown subject"])).toBeUndefined();
  });

  it("returns matching Google Books ISBN metadata", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      items: [{ volumeInfo: { title: "範例書", authors: ["作者甲", "作者乙"], categories: ["Literature"], imageLinks: { thumbnail: "http://books.google.com/books/content?id=cover" }, industryIdentifiers: [{ type: "ISBN_13", identifier: "9780000000002" }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(lookupBookByIsbn("978-0-0000-0000-2")).resolves.toEqual({ title: "範例書", author: "作者甲、作者乙", category: "文學小說", coverUrl: "https://books.google.com/books/content?id=cover" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("isbn%3A9780000000002");
  });

  it("falls back to Open Library when Google Books has no matching volume", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ totalItems: 0, items: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ "ISBN:9780000000002": { title: "備援書目", authors: [{ name: "作者乙" }], subjects: [{ name: "Psychology" }], cover: { medium: "https://covers.openlibrary.org/b/id/321-M.jpg" } } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(lookupBookByIsbn("9780000000002")).resolves.toEqual({ title: "備援書目", author: "作者乙", category: "心理成長", coverUrl: "https://covers.openlibrary.org/b/id/321-M.jpg" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain("openlibrary.org/api/books");
  });

  it("returns null for invalid ISBN input", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(lookupBookByIsbn("abc")).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stops after the shared eight-second timeout instead of waiting again for fallback", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<never>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));
    vi.stubGlobal("fetch", fetchMock);

    const lookup = lookupBookByIsbn("9780000000002");
    await vi.advanceTimersByTimeAsync(8000);
    await expect(lookup).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
